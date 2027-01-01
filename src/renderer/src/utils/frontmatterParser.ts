// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import yaml from 'js-yaml'
import { logger } from './logger'
import { FRONTMATTER_REGEX } from '../../../shared/markdown/previewPipeline'

/**
 * Represents parsed YAML frontmatter data.
 * Values can be primitives, arrays, or nested objects.
 */
export type FrontmatterValue =
  | string
  | number
  | boolean
  | null
  | FrontmatterValue[]
  | { [key: string]: FrontmatterValue }

export interface FrontmatterData {
  [key: string]: FrontmatterValue
}

export interface ExtractedFrontmatter {
  /** Parsed frontmatter data, or null if none found or invalid */
  frontmatter: FrontmatterData | null
  /** The markdown body without frontmatter */
  body: string
  /** Number of lines the frontmatter occupies (the body's line numbers start after it) */
  frontmatterLineCount: number
  /** Whether parsing failed (for fallback rendering) */
  parseError: boolean
  /** Raw frontmatter YAML (for fallback code block) */
  rawFrontmatter: string | null
}

/**
 * YAML frontmatter at the start of a document – one expression shared with
 * main's comment render check (shared/markdown/previewPipeline.ts).
 */

/** Maximum frontmatter size in bytes (100KB) to prevent DoS via large YAML */
const MAX_FRONTMATTER_SIZE = 100_000

/**
 * Most values one block may hold once its aliases (`*name`) are written out. A
 * few KB of text can name one list many times and grow to millions of table
 * cells, which would freeze the window.
 */
const MAX_FRONTMATTER_VALUES = 10_000

/** Most letters one block may show once its aliases are written out: twice what the size limit lets in without any. */
const MAX_FRONTMATTER_TEXT = 200_000

/** Most letters js-yaml may put together while it reads one block: a rough count that is never too low, so it stands well above the limit for what is shown. */
const MAX_PARSE_TEXT = 1_000_000

/** Longer than any number, `true` or `[object Object]` in a key, with its comma. */
const SHORT_VALUE_TEXT = 32

/** The block grows past a limit once its aliases are written out. */
class FrontmatterTooLargeError extends Error {}

/**
 * Extracts YAML frontmatter from markdown content.
 *
 * @param content - Raw markdown content
 * @returns Extracted frontmatter data and body content
 *
 * @example
 * const { frontmatter, body } = extractFrontmatter(`---
 * title: My Doc
 * ---
 * # Content`)
 * // frontmatter = { title: 'My Doc' }
 * // body = '# Content'
 */
export function extractFrontmatter(content: string): ExtractedFrontmatter {
  const match = content.match(FRONTMATTER_REGEX)

  if (!match) {
    return {
      frontmatter: null,
      body: content,
      frontmatterLineCount: 0,
      parseError: false,
      rawFrontmatter: null
    }
  }

  const [, frontmatterYaml, body] = match

  // Count lines in frontmatter block (including --- delimiters)
  const frontmatterLineCount = frontmatterYaml.split(/\r?\n/).length + 2

  // Prevent DoS via extremely large YAML
  if (frontmatterYaml.length > MAX_FRONTMATTER_SIZE) {
    logger.warn('[frontmatterParser] Frontmatter exceeds size limit: ' + frontmatterYaml.length + ' bytes')
    return {
      frontmatter: null,
      body,
      frontmatterLineCount,
      parseError: true,
      rawFrontmatter: frontmatterYaml.slice(0, 1000) + '\n... (truncated, exceeds 100KB limit)'
    }
  }

  try {
    const data = yaml.load(frontmatterYaml, {
      schema: yaml.JSON_SCHEMA,
      listener: parseBudget()
    }) as FrontmatterData | null

    // Handle empty frontmatter (just ---)
    if (data === null || typeof data !== 'object') {
      return {
        frontmatter: null,
        body,
        frontmatterLineCount,
        parseError: false,
        rawFrontmatter: frontmatterYaml
      }
    }

    if (isTooLargeToDraw(data)) throw new FrontmatterTooLargeError()

    return {
      frontmatter: data,
      body,
      frontmatterLineCount,
      parseError: false,
      rawFrontmatter: frontmatterYaml
    }
  } catch (error) {
    if (error instanceof FrontmatterTooLargeError) {
      logger.warn('[frontmatterParser] Frontmatter holds too many values')
      return {
        frontmatter: null,
        body,
        frontmatterLineCount,
        parseError: true,
        rawFrontmatter: frontmatterYaml.slice(0, 1000) + '\n... (truncated, too many values)'
      }
    }
    // Invalid YAML - log where it is and return raw for fallback rendering
    logger.warn('[frontmatterParser] Failed to parse YAML', yamlErrorPlace(error))
    return {
      frontmatter: null,
      body,
      frontmatterLineCount,
      parseError: true,
      rawFrontmatter: frontmatterYaml
    }
  }
}

/**
 * A js-yaml listener that stops the parse once the block passes {@link MAX_PARSE_TEXT}.
 * A value that is named many times could take gigabytes before {@link isTooLargeToDraw}
 * sees the result. js-yaml cuts a list that is used as a key since 4.3.3; the budget
 * still charges each list the length of its whole text, each time it is named.
 */
function parseBudget(): NonNullable<yaml.LoadOptions['listener']> {
  let total = 0
  /** `total` at the start of each value that is still being read */
  const starts: number[] = []
  const costs = new Map<unknown, number>()
  return (event, state) => {
    if (event === 'open') {
      starts.push(total)
      return
    }
    const start = starts.pop() ?? 0
    const value: unknown = state.result
    if (value === null || typeof value !== 'object') {
      total += typeof value === 'string' ? value.length + 1 : SHORT_VALUE_TEXT
    } else if (state.kind === null) {
      // An alias. One without a cost names a list that is still being read, so it holds itself
      total += costs.get(value) ?? Infinity
    } else {
      // Its items too: js-yaml does not report an empty one
      total += SHORT_VALUE_TEXT * (Array.isArray(value) ? value.length + 1 : 1)
      costs.set(value, total - start)
    }
    if (total > MAX_PARSE_TEXT) throw new FrontmatterTooLargeError()
  }
}

/** Whether `data` is past {@link MAX_FRONTMATTER_VALUES} or {@link MAX_FRONTMATTER_TEXT} when it is drawn; also true for a value that holds itself. */
function isTooLargeToDraw(data: FrontmatterData): boolean {
  let letters = 0
  const waiting: FrontmatterValue[] = [data]
  // A list that grows while it is walked: every value counts each time it is named
  for (const value of waiting) {
    if (typeof value === 'string') letters += value.length
    if (value !== null && typeof value === 'object') {
      const held = Array.isArray(value) ? value : Object.values(value)
      if (waiting.length + held.length > MAX_FRONTMATTER_VALUES) return true
      waiting.push(...held)
      if (!Array.isArray(value)) for (const key of Object.keys(value)) letters += key.length
    }
    if (letters > MAX_FRONTMATTER_TEXT) return true
  }
  return false
}

/**
 * What the log may hold of a YAML error: its name and its place in the file
 * (both from 1). Never the error itself: js-yaml puts the document's text in
 * `message`, `mark.buffer` and `mark.snippet`.
 */
function yamlErrorPlace(error: unknown): { name: string; line?: number; column?: number } {
  if (!(error instanceof yaml.YAMLException)) return { name: error instanceof Error ? error.name : 'unknown' }
  // An error can come without a mark, whatever its type says
  const mark: yaml.Mark | undefined = error.mark
  // js-yaml counts from 0, and from the line after the opening ---
  return { name: error.name, ...(mark && { line: mark.line + 2, column: mark.column + 1 }) }
}

/**
 * Formats a frontmatter value for display.
 * Handles arrays, objects, and primitives.
 */
export function formatFrontmatterValue(value: FrontmatterValue): string {
  if (value === null) {
    return ''
  }

  if (Array.isArray(value)) {
    return value.map((v) => formatFrontmatterValue(v)).join(', ')
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}
