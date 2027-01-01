// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { basename, join } from 'path'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { app } from 'electron'
import { ErrorCode, ERROR_MESSAGES } from '../../../../shared/errors'
import { DOCUMENT_IMPORT } from '../../../../shared/constants'
import { validateFileForImport } from '../../../utils/fileUtils'
import { TimeoutError, withTimeout } from '../../../utils/withTimeout'
import { stopOfficeConversions } from '../stopOfficeConversions'
import { isoToTessLang } from '../isoToTessLang'
import { LITEPARSE_EXCLUDED_EXTENSIONS } from '../extensions'
import { findUntrustedConversionTool, currentUntrustedRoots } from '../conversionToolGuard'
import { logger } from '../../LoggingService'
import { redactPath } from '../../../utils/redactUserInput'
import { untrustedToolMessage } from '../../../../shared/errors'
import type {
  IConverter,
  IConfigurableConverter,
  ValidationResult,
  ConversionResult,
  FileTypeCategory,
  ImportOptions,
  DependencyStatus
} from '../types'

/** Maximum pages for screenshot generation */
const MAX_SCREENSHOT_PAGES = 100

/** Maximum pages to parse from a document */
const MAX_PARSE_PAGES = 1000

/** Conversion timeout for Office documents via LibreOffice (ms) */
const CONVERSION_TIMEOUT_MS = 60_000

/** PDF extensions -- always available */
const PDF_EXTENSIONS = ['pdf']

/** Office extensions -- require LibreOffice (from shared constants) */
const OFFICE_EXTENSIONS: readonly string[] = DOCUMENT_IMPORT.LIBREOFFICE_EXTENSIONS

/**
 * Image extensions -- read natively by LiteParse (its Rust `image` decoder),
 * no external tool needed (#250). Excluded formats (svg) are filtered out.
 */
const IMAGE_EXTENSIONS: readonly string[] = DOCUMENT_IMPORT.IMAGE_EXTENSIONS.filter(
  (ext) => !LITEPARSE_EXCLUDED_EXTENSIONS.has(ext)
)

/**
 * LiteParse document converter
 *
 * Converts PDF, Office, and image files to spatial text using @llamaindex/liteparse.
 * Supports OCR, page screenshots, and YAML frontmatter generation.
 *
 * Extension registration is two-phase:
 * - Sync at startup: PDF and images (LiteParse reads both natively, #250)
 * - Async after DependencyDetector: Office extensions, when LibreOffice is `found`
 *
 * Implements IConfigurableConverter for per-import options via createConfigured().
 *
 * @see Issue #132 -- LiteParse document import
 */
export class LiteParseConverter implements IConverter, IConfigurableConverter {
  readonly requiresConversion = true
  readonly category: FileTypeCategory = 'document'

  private readonly options: ImportOptions
  private readonly deps: DependencyStatus

  /**
   * @param deps - System dependency availability (LibreOffice)
   * @param options - Per-import configuration (OCR, language, screenshots, DPI)
   */
  constructor(
    deps: DependencyStatus = { libreOffice: 'missing' },
    options: ImportOptions = {}
  ) {
    this.deps = deps
    this.options = options
  }

  /**
   * Supported extensions based on available system dependencies.
   * PDF and images are always included; Office extensions are added once
   * LibreOffice is found.
   */
  get supportedExtensions(): string[] {
    const exts = [...PDF_EXTENSIONS, ...IMAGE_EXTENSIONS]
    if (this.deps.libreOffice === 'found') {
      exts.push(...OFFICE_EXTENSIONS)
    }
    return exts
  }

  /**
   * Create a configured converter instance for a single import operation.
   * The returned instance has the same dependency status but different options.
   */
  createConfigured(options: ImportOptions): LiteParseConverter {
    return new LiteParseConverter(this.deps, options)
  }

  /**
   * Validate a document file before conversion.
   * Encryption is detected during conversion, not validation.
   */
  async validate(filePath: string): Promise<ValidationResult> {
    return validateFileForImport(filePath)
  }

  /**
   * Convert a document to spatial text with YAML frontmatter.
   *
   * @param filePath - Absolute path to the document file
   * @returns Conversion result with content or error
   */
  async convert(filePath: string): Promise<ConversionResult> {
    const fileName = basename(filePath)
    const ext = fileName.split('.').pop()?.toLowerCase() ?? ''

    // Enforce the blocking size cap before any parsing. The document-import IPC
    // path calls convert() directly (bypassing ImportService validation), so this
    // is the guard that bounds memory-bomb inputs to the native parser on this path.
    const validation = await this.validate(filePath)
    if (!validation.valid) {
      // `validateFileForImport` always sets `error` on an invalid result; the `??`
      // is a defensive type-narrowing default, not a reachable branch. Derive the
      // message from the code so a missing file vs an over-size file stay distinct.
      const code = validation.error ?? ErrorCode.IMPORT_CONVERSION_FAILED
      return {
        success: false,
        error: ERROR_MESSAGES[code],
        errorCode: code
      }
    }

    // LiteParse finds LibreOffice itself, by name on PATH (#250). Refuse when
    // the binary it would run is unsafe (project, temp, network share, ...).
    const untrusted = findUntrustedConversionTool(ext, currentUntrustedRoots())
    if (untrusted) {
      logger.warn('Refused conversion: untrusted tool on PATH', {
        tool: untrusted.name,
        reason: untrusted.reason,
        path: redactPath(untrusted.path)
      })
      return {
        success: false,
        error: untrustedToolMessage(untrusted.name, untrusted.reason),
        errorCode: ErrorCode.IMPORT_UNTRUSTED_TOOL
      }
    }

    // Dynamic import -- LiteParse is ESM-only
    const { LiteParse } = await import('@llamaindex/liteparse')

    const tessdataPath = this.resolveTessdataPath()
    const ocrEnabled = this.options.ocr !== false
    const ocrLanguage = isoToTessLang(this.options.ocrLanguage)
    const dpi = this.options.dpi ?? 150

    const parser = new LiteParse({
      ocrEnabled,
      ocrLanguage,
      dpi,
      // By default 2.26 switches to another engine once its model is in the user's home folder.
      // Erfana ships the Tesseract data, so the engine never depends on that folder.
      ocrBackend: 'tesseract' as const,
      outputFormat: 'text' as const,
      maxPages: MAX_PARSE_PAGES,
      // 2.x defaults `ocrFailureFatal` to true: when OCR fails on every text-sparse page the
      // whole parse rejects. 1.x caught OCR errors page by page and kept the text it had
      // already recovered, so a text PDF with one unscannable page still imported. Keep that
      // user-visible behaviour: a systemic OCR failure now yields partial text instead of a
      // hard IMPORT_CONVERSION_FAILED. (Review finding 1, PR #167.)
      ocrFailureFatal: false,
      ...(tessdataPath ? { tessdataPath } : {})
    })

    // Parse document with timeout enforcement (NFR-005: 60s for LibreOffice conversions)
    let result: { pages: Array<{ pageNum: number; text: string }>; text: string }
    try {
      result = await withTimeout(parser.parse(filePath), CONVERSION_TIMEOUT_MS, 'Document conversion')
    } catch (error) {
      // The library cannot be told to stop. On Linux its LibreOffice could outlive Erfana (#388).
      if (error instanceof TimeoutError && process.platform === 'linux') await stopOfficeConversions()
      return this.handleParseError(error, fileName)
    }

    // Check for empty content
    if (!result.text || result.text.trim().length === 0) {
      const hint = ocrEnabled ? '' : ' Try enabling OCR in import options.'
      return {
        success: false,
        error: `Document has no text content.${hint}`,
        errorCode: ErrorCode.IMPORT_EMPTY
      }
    }

    // Handle screenshots if requested (non-fatal on failure)
    let screenshotDir: string | undefined
    if (this.options.screenshots) {
      try {
        screenshotDir = await this.generateScreenshots(parser, filePath, result.pages.length)
      } catch {
        // Screenshot failure is non-fatal -- conversion still succeeds
      }
    }

    // Build YAML frontmatter + content
    const truncated = result.pages.length >= MAX_PARSE_PAGES
    const frontmatter = this.buildFrontmatter(fileName, ext, result.pages.length, ocrEnabled, truncated)
    const content = frontmatter + result.text

    return {
      success: true,
      content,
      ...(screenshotDir ? { screenshotDir } : {})
    }
  }

  /**
   * Resolve tessdata path for offline Tesseract language data.
   * In production: extraResources/tessdata. In development: resources/tessdata.
   */
  private resolveTessdataPath(): string | undefined {
    try {
      if (app.isPackaged) {
        return join(process.resourcesPath, 'tessdata')
      }
      return join(app.getAppPath(), 'resources', 'tessdata')
    } catch {
      // app not available (e.g., in tests) -- let Tesseract use default
      return undefined
    }
  }

  /**
   * Generate page screenshots to a temporary directory.
   * Caps at MAX_SCREENSHOT_PAGES to prevent excessive disk usage.
   */
  private async generateScreenshots(
    parser: {
      screenshot(
        input: string,
        pageNumbers?: number[]
      ): Promise<Array<{ pageNum: number; imageBuffer: Buffer }>>
    },
    filePath: string,
    totalPages: number
  ): Promise<string> {
    const pagesToCapture = Math.min(totalPages, MAX_SCREENSHOT_PAGES)
    const pageNumbers = Array.from({ length: pagesToCapture }, (_, i) => i + 1)

    const screenshotDir = await mkdtemp(join(tmpdir(), 'erfana-screenshots-'))
    try {
      const results = await parser.screenshot(filePath, pageNumbers)

      for (const shot of results) {
        const paddedNum = String(shot.pageNum).padStart(3, '0')
        await writeFile(join(screenshotDir, `page-${paddedNum}.png`), shot.imageBuffer)
      }

      return screenshotDir
    } catch (error) {
      // Clean up temp dir on failure to prevent leaks
      try {
        await rm(screenshotDir, { recursive: true, force: true })
      } catch {
        // Cleanup failure is non-fatal
      }
      throw error
    }
  }

  /**
   * Build YAML frontmatter for the converted document.
   */
  private buildFrontmatter(
    fileName: string,
    format: string,
    pageCount: number,
    ocrEnabled: boolean,
    truncated: boolean
  ): string {
    const date = new Date().toISOString().split('T')[0]
    const lines = [
      '---',
      `source: "${fileName.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r]/g, ' ')}"`,
      `format: ${format}`,
      `pages: ${pageCount}`,
      `date: ${date}`,
      `parser: liteparse`,
      `ocr: ${ocrEnabled}`
    ]
    if (truncated) {
      lines.push(`truncated: true`)
    }
    lines.push('---', '', '')
    return lines.join('\n')
  }

  /**
   * Handle LiteParse parse errors with appropriate error codes.
   */
  private handleParseError(error: unknown, fileName: string): ConversionResult {
    const message = error instanceof Error ? error.message : String(error)
    const lowerMessage = message.toLowerCase()

    // Encrypted/password-protected document
    if (lowerMessage.includes('password') || lowerMessage.includes('encrypted')) {
      return {
        success: false,
        error: `Document is password protected: ${fileName}`,
        errorCode: ErrorCode.IMPORT_ENCRYPTED
      }
    }

    // Page limit exceeded
    if (lowerMessage.includes('page limit') || lowerMessage.includes('too many pages')) {
      return {
        success: false,
        error: `Document exceeds maximum page limit: ${fileName}`,
        errorCode: ErrorCode.IMPORT_PAGE_LIMIT_EXCEEDED
      }
    }

    // Timeout
    if (lowerMessage.includes('timeout') || lowerMessage.includes('timed out')) {
      return {
        success: false,
        error: `Document conversion timed out: ${fileName}`,
        errorCode: ErrorCode.IMPORT_TIMEOUT
      }
    }

    // Generic conversion failure – do not leak raw error details to renderer
    return {
      success: false,
      error: 'Document conversion failed',
      errorCode: ErrorCode.IMPORT_CONVERSION_FAILED
    }
  }
}

/**
 * Get the extensions an external tool unlocks for a given dependency state:
 * Office formats when LibreOffice is `found`. Images are not listed – LiteParse
 * reads them natively, so they never depend on a tool.
 * Used by ConverterRegistry.updateConverterExtensions().
 *
 * @param deps - Dependency status
 * @returns Extensions to add (excluding LITEPARSE_EXCLUDED_EXTENSIONS)
 */
export function getExtensionsForDependencies(deps: DependencyStatus): string[] {
  const exts: string[] = []
  if (deps.libreOffice === 'found') {
    exts.push(...OFFICE_EXTENSIONS)
  }
  return exts.filter((ext) => !LITEPARSE_EXCLUDED_EXTENSIONS.has(ext))
}

/**
 * Factory function for LiteParseConverter
 */
export function createLiteParseConverter(
  deps?: DependencyStatus,
  options?: ImportOptions
): LiteParseConverter {
  return new LiteParseConverter(deps, options)
}

/** Re-export extension constants for use by ConverterRegistry */
export { OFFICE_EXTENSIONS, IMAGE_EXTENSIONS }
