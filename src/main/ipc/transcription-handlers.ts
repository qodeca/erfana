// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Transcription IPC Handlers
 *
 * Registers all transcription-related IPC handlers for audio import,
 * progress streaming, cancellation, and API key management.
 *
 * Channels:
 * - transcription:import     - Full import with progress streaming
 * - transcription:cancel     - Cancel active transcription
 * - transcription:validate   - Quick audio file validation
 * - transcription:setApiKey  - Store API key in safeStorage
 * - transcription:hasApiKey  - Check if API key exists
 * - transcription:clearApiKey - Remove stored API key
 * - transcription:whisperEnsureBinary  - Download whisper.cpp binary
 * - transcription:whisperEnsureModel   - Download whisper model
 * - transcription:whisperListModels    - List installed models
 * - transcription:whisperDeleteModel   - Delete a model
 * - transcription:whisperCancelDownload - Cancel the running binary or model download
 *
 * @see Issue #75 - Media import with transcription
 * @see Issue #111 - Local Whisper transcription backend
 */
import type { WebContents } from 'electron'
import { writeFile, mkdir } from 'fs/promises'
import { join, basename, extname, isAbsolute, normalize } from 'path'
import { TRANSCRIPTION_CHANNELS } from '../../shared/ipc/transcription-channels'
import {
  TranscriptionImportRequestSchema,
  type TranscriptionImportResult,
  type TranscriptionProgress,
  type TranscriptionBackend,
  type TranscriptionLanguage,
  type WhisperModel,
  WhisperModelSchema
} from '../../shared/ipc/transcription-schema'
import { AppError, ErrorCode, getUserFriendlyMessage } from '../../shared/errors'
import { IMPORT, VIDEO_IMPORT, TRANSCRIPTION } from '../../shared/constants'
import { transcriptionService } from '../services/TranscriptionService'
import { localWhisperService } from '../services/LocalWhisperService'
import { whisperModelManager } from '../services/WhisperModelManager'
import type { ProgressCallback } from '../services/WhisperModelManager'
import { binaryProgress, modelProgress } from '../services/whisperSetupProgress'
import { audioMetadataService } from '../services/AudioMetadataService'
import { audioExtractionService } from '../services/AudioExtractionService'
import type { SegmentedExtractionResult } from '../services/AudioExtractionService'
import { apiKeyService } from '../services/ApiKeyService'
import { ApiKeyEncryptionUnavailableError } from '../services/apiKeyErrors'
import { globalSettingsService } from '../services/GlobalSettingsService'
import { fileService } from '../services/FileService'
import { logger } from '../services/LoggingService'
import { changeExtension, sanitizeFileName, findAvailableFileName, formatDuration } from '../utils/fileUtils'
import { isVideoExtension } from '../services/import/extensions'
import { isAbortError } from '../utils/isAbortError'
import { redactedLogError } from '../utils/redactUserInput'
import { registerHandle } from './registry'

/** Active AbortController for current transcription */
let activeController: AbortController | null = null

/** A whisper ensure request still running; `controller` feeds the manager's signal. */
interface DownloadRequest {
  cancelled: boolean
  controller: AbortController
}

/**
 * Whisper ensure requests still running. Cancel marks each one, so its abort
 * is reported as cancelled, and aborts its controller. The signal is handed to
 * the manager, so it also stops a download the manager has not registered yet
 * (while it checks the install and prepares its folders), which
 * `whisperModelManager.cancelDownloads()` cannot reach. The manager deletes
 * the partials either way.
 *
 * No sender is recorded: cancel is app-wide by design, because there is one
 * model store per app, so Cancel in any window stops every running download.
 */
const runningDownloads = new Set<DownloadRequest>()

/** Result of a whisper download; `cancelled` marks a user cancel, not an error to show */
type WhisperDownloadResult = { success: boolean; path?: string; error?: string; cancelled?: boolean }
const DOWNLOAD_CANCELLED: WhisperDownloadResult = { success: false, cancelled: true, error: 'Download cancelled' }

/** Sends download progress to the window that asked, while it lives. */
function progressSender(webContents: WebContents): ProgressCallback {
  return (progress) => {
    try {
      if (!webContents.isDestroyed()) {
        webContents.send(TRANSCRIPTION_CHANNELS.WHISPER_DOWNLOAD_PROGRESS, progress)
      }
    } catch {
      // WebContents may be destroyed during download
    }
  }
}

/** Start tracking a whisper ensure request; `release` stops tracking it. */
function trackDownload(): { request: DownloadRequest; release: () => void } {
  const request: DownloadRequest = { cancelled: false, controller: new AbortController() }
  runningDownloads.add(request)
  return { request, release: () => runningDownloads.delete(request) }
}

/** The manager reports an abort as an `AppError` whose cause is the AbortError. */
function isDownloadAbort(error: unknown): boolean {
  return isAbortError(error instanceof AppError ? error.originalError : error)
}

/**
 * The IPC result for a failed whisper ensure call. Only an abort after Cancel
 * is reported as cancelled: an error that lands after Cancel (an integrity
 * failure, say) stays an error. Both are logged, the abort at debug level.
 */
function downloadFailure(
  error: unknown,
  request: DownloadRequest,
  artifact: 'binary' | 'model'
): WhisperDownloadResult {
  if (request.cancelled && isDownloadAbort(error)) {
    logger.debug(`Whisper ${artifact} download cancelled`, { error: redactedLogError(error)?.message })
    return DOWNLOAD_CANCELLED
  }
  logger.error(`Failed to ensure whisper ${artifact}`, redactedLogError(error))
  return {
    success: false,
    error: error instanceof Error ? error.message : `Failed to download whisper ${artifact}`
  }
}

/**
 * Route a transcription call to the appropriate backend
 */
async function transcribeWithBackend(
  filePath: string,
  language: TranscriptionLanguage,
  backend: TranscriptionBackend,
  whisperModel: WhisperModel,
  onProgress: (progress: TranscriptionProgress) => void,
  signal: AbortSignal
): Promise<import('../../shared/ipc/transcription-schema').TranscriptionResult> {
  if (backend === 'local') {
    return localWhisperService.transcribe({
      filePath,
      language,
      model: whisperModel,
      signal,
      onProgress
    })
  }
  return transcriptionService.transcribe(filePath, language, onProgress, signal)
}

/**
 * Register all transcription IPC handlers
 */
export function registerTranscriptionHandlers(): void {
  /**
   * Full import with progress streaming
   *
   * 1. Validates request with Zod
   * 2. Checks API key exists
   * 3. Validates audio file
   * 4. Gets project path
   * 5. Creates AbortController
   * 6. Calls transcriptionService.transcribe() with progress callback
   * 7. Writes markdown to import/ directory
   * 8. Returns result
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.IMPORT,
    async (event, request: unknown): Promise<TranscriptionImportResult> => {
      // Validate request schema
      const parseResult = TranscriptionImportRequestSchema.safeParse(request)
      if (!parseResult.success) {
        logger.error('Transcription import validation error', parseResult.error)
        return {
          success: false,
          error: 'Invalid request: ' + parseResult.error.issues[0]?.message,
          errorCode: ErrorCode.TRANSCRIPTION_FAILED
        }
      }

      const { filePath, language } = parseResult.data

      // Validate file path (prevent path traversal)
      if (!isAbsolute(filePath) || normalize(filePath) !== filePath) {
        return {
          success: false,
          error: 'Invalid file path',
          errorCode: ErrorCode.TRANSCRIPTION_FAILED
        }
      }

      // Prevent concurrent transcriptions
      if (activeController) {
        return {
          success: false,
          error: 'A transcription is already in progress',
          errorCode: ErrorCode.TRANSCRIPTION_FAILED
        }
      }

      // Read active backend from settings
      const transcriptionSettings = globalSettingsService.getSetting('transcription')
      const backend: TranscriptionBackend = transcriptionSettings?.backend ?? 'openai'
      const whisperModel: WhisperModel = transcriptionSettings?.whisperModel ?? 'base'

      // Check API key (only required for OpenAI backend)
      if (backend === 'openai') {
        const apiKey = await apiKeyService.getKey('openai')
        if (!apiKey) {
          return {
            success: false,
            error: 'No API key configured. Add your OpenAI API key in Settings.',
            errorCode: ErrorCode.TRANSCRIPTION_NO_API_KEY
          }
        }
      }

      // Check project is open
      const projectPath = fileService.getProjectPath()
      if (!projectPath) {
        return {
          success: false,
          error: 'No project is currently open.',
          errorCode: ErrorCode.TRANSCRIPTION_FAILED
        }
      }

      // Create AbortController
      activeController = new AbortController()

      // Progress callback that streams to renderer
      const webContents = event.sender
      const sendProgress = (progress: TranscriptionProgress): void => {
        try {
          if (!webContents.isDestroyed()) {
            webContents.send(TRANSCRIPTION_CHANNELS.PROGRESS, progress)
          }
        } catch {
          // WebContents may be destroyed during transcription
        }
      }

      // Detect video vs. audio path
      const ext = extname(filePath).slice(1).toLowerCase()
      const isVideo = isVideoExtension(ext)

      try {
        if (isVideo) {
          // Video path: check ffmpeg, extract audio, then transcribe
          if (!audioExtractionService.isAvailable()) {
            return {
              success: false,
              error: 'Video import requires ffmpeg which is not available.',
              errorCode: ErrorCode.VIDEO_FFMPEG_UNAVAILABLE
            }
          }

          const hasAudio = await audioExtractionService.hasAudioStream(filePath)
          if (!hasAudio) {
            return {
              success: false,
              error: 'This video file contains no audio track to transcribe.',
              errorCode: ErrorCode.VIDEO_NO_AUDIO_TRACK
            }
          }

          // Get video metadata for frontmatter (best-effort)
          let resolution: string | undefined
          let videoCodec: string | undefined
          let videoDuration = 0
          try {
            const videoMetadata = await audioExtractionService.getVideoMetadata(filePath)
            resolution = videoMetadata.resolution
            videoCodec = videoMetadata.videoCodec
            videoDuration = videoMetadata.durationSeconds
          } catch {
            // Metadata is optional – continue without it
          }

          // Choose extraction strategy based on duration
          const isLongVideo = videoDuration > TRANSCRIPTION.CHUNK_BOUNDARY_SECONDS

          let transcript: string
          let detectedLanguage: string | undefined

          if (isLongVideo) {
            // Long video: segmented extraction + per-segment transcription
            let segmented: SegmentedExtractionResult | undefined
            try {
              segmented = await audioExtractionService.extractAudioSegments(
                filePath,
                undefined,
                (extractionPercent) => {
                  sendProgress({
                    percent: extractionPercent * VIDEO_IMPORT.EXTRACTION_PROGRESS_WEIGHT,
                    phase: 'Extracting audio...'
                  })
                },
                activeController.signal
              )

              const transcriptParts: string[] = []
              const segmentCount = segmented.segmentPaths.length

              for (let i = 0; i < segmentCount; i++) {
                const segmentPath = segmented.segmentPaths[i]
                const result = await transcribeWithBackend(
                  segmentPath,
                  language,
                  backend,
                  whisperModel,
                  (progress) => {
                    // Map each segment's progress to its slice of 20–100%
                    const segmentStart = 20 + (i / segmentCount) * 80
                    const segmentRange = 80 / segmentCount
                    sendProgress({
                      percent: Math.min(segmentStart + (progress.percent / 100) * segmentRange, 100),
                      phase: progress.phase
                    })
                  },
                  activeController.signal
                )

                if (!result.success || !result.transcript) {
                  return {
                    success: false,
                    error: result.error || 'Transcription failed',
                    errorCode: result.errorCode || ErrorCode.TRANSCRIPTION_FAILED
                  }
                }

                transcriptParts.push(result.transcript)
                if (!detectedLanguage && result.language) {
                  detectedLanguage = result.language
                }
              }

              transcript = transcriptParts.join(' ')
            } finally {
              if (segmented) {
                await audioExtractionService.cleanupTempFiles(segmented.segmentPaths)
              }
            }
          } else {
            // Short video: single extraction + single transcription
            const extraction = await audioExtractionService.extractAudio(
              filePath,
              (extractionPercent) => {
                sendProgress({
                  percent: extractionPercent * VIDEO_IMPORT.EXTRACTION_PROGRESS_WEIGHT,
                  phase: 'Extracting audio...'
                })
              },
              activeController.signal
            )

            try {
              const result = await transcribeWithBackend(
                extraction.audioPath,
                language,
                backend,
                whisperModel,
                (progress) => {
                  sendProgress({
                    percent: Math.min(
                      VIDEO_IMPORT.EXTRACTION_PROGRESS_WEIGHT * 100 +
                      progress.percent * (1 - VIDEO_IMPORT.EXTRACTION_PROGRESS_WEIGHT),
                      100
                    ),
                    phase: progress.phase
                  })
                },
                activeController.signal
              )

              if (!result.success || !result.transcript) {
                return {
                  success: false,
                  error: result.error || 'Transcription failed',
                  errorCode: result.errorCode || ErrorCode.TRANSCRIPTION_FAILED
                }
              }

              transcript = result.transcript
              detectedLanguage = result.language
            } finally {
              await audioExtractionService.cleanupTempFile(extraction.audioPath)
            }
          }

          const duration = videoDuration || 0
          const fileName = basename(filePath)
          const durationFormatted = formatDuration(duration)
          const date = new Date().toISOString()

          const frontmatterLines = [
            '---',
            `source: "${fileName}"`,
            `type: video`,
            `duration: "${durationFormatted}"`,
            `date: "${date}"`,
            `language: ${language === 'auto' ? (detectedLanguage || 'auto') : language}`,
            `transcription_backend: ${backend}`
          ]

          if (resolution) {
            frontmatterLines.push(`resolution: "${resolution}"`)
          }

          if (videoCodec) {
            frontmatterLines.push(`video_codec: "${videoCodec}"`)
          }

          frontmatterLines.push('---', '', transcript, '')

          const markdown = frontmatterLines.join('\n')

          // Write to import/ directory
          const importDir = join(projectPath, IMPORT.DIR_NAME)
          await mkdir(importDir, { recursive: true })

          const outputFileName = sanitizeFileName(changeExtension(fileName, '.md'))
          const outputPath = await findAvailableFileName(importDir, outputFileName)
          await writeFile(outputPath, markdown, 'utf-8')

          logger.info('Video transcription import complete', { outputPath })

          return {
            success: true,
            outputPath
          }
        } else {
          // Audio path: route to appropriate backend
          const result = await transcribeWithBackend(
            filePath,
            language,
            backend,
            whisperModel,
            sendProgress,
            activeController.signal
          )

          if (!result.success || !result.transcript) {
            return {
              success: false,
              error: result.error || 'Transcription failed',
              errorCode: result.errorCode || ErrorCode.TRANSCRIPTION_FAILED
            }
          }

          // Get duration for frontmatter
          let duration = result.duration || 0
          try {
            if (!duration) {
              duration = await audioMetadataService.getDuration(filePath)
            }
          } catch {
            // Duration is optional in frontmatter
          }

          // Format markdown with YAML frontmatter
          const fileName = basename(filePath)
          const durationFormatted = formatDuration(duration)
          const date = new Date().toISOString()

          const markdown = [
            '---',
            `source: "${fileName}"`,
            `duration: "${durationFormatted}"`,
            `date: "${date}"`,
            `language: ${language === 'auto' ? (result.language || 'auto') : language}`,
            `transcription_backend: ${backend}`,
            '---',
            '',
            result.transcript,
            ''
          ].join('\n')

          // Write to import/ directory
          const importDir = join(projectPath, IMPORT.DIR_NAME)
          await mkdir(importDir, { recursive: true })

          const outputFileName = sanitizeFileName(changeExtension(fileName, '.md'))
          const outputPath = await findAvailableFileName(importDir, outputFileName)
          await writeFile(outputPath, markdown, 'utf-8')

          logger.info('Transcription import complete', { outputPath })

          return {
            success: true,
            outputPath
          }
        }
      } catch (error) {
        logger.error('Transcription import failed', error instanceof Error ? error : undefined)

        return {
          success: false,
          error: getUserFriendlyMessage(error),
          errorCode: ErrorCode.TRANSCRIPTION_FAILED
        }
      } finally {
        activeController = null
      }
    }
  )

  /**
   * Cancel active transcription
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.CANCEL,
    async (): Promise<{ success: boolean; error?: string }> => {
      if (activeController) {
        activeController.abort()
        activeController = null
        logger.info('Transcription cancelled by user')
        return { success: true }
      }
      return { success: false, error: 'No active transcription' }
    }
  )

  /**
   * Quick validation of audio file
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.VALIDATE,
    async (
      _event,
      filePath: string
    ): Promise<{
      valid: boolean
      error?: string
      durationSeconds?: number
      sizeInMB: number
    }> => {
      if (!filePath || typeof filePath !== 'string') {
        return { valid: false, error: 'Invalid file path', sizeInMB: 0 }
      }

      // Validate file path (prevent path traversal)
      if (!isAbsolute(filePath) || normalize(filePath) !== filePath) {
        return { valid: false, error: 'Invalid file path', sizeInMB: 0 }
      }

      try {
        const result = await audioMetadataService.validate(filePath)
        return {
          valid: result.valid,
          error: result.error,
          durationSeconds: result.durationSeconds,
          sizeInMB: result.sizeInMB
        }
      } catch (error) {
        logger.error('Validation failed', error instanceof Error ? error : undefined)
        return {
          valid: false,
          error: 'Validation failed',
          sizeInMB: 0
        }
      }
    }
  )

  /**
   * Store API key in safeStorage
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.SET_API_KEY,
    async (_event, apiKey: string): Promise<{ success: boolean; error?: string }> => {
      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length === 0) {
        return { success: false, error: 'Invalid API key' }
      }

      try {
        await apiKeyService.storeKey('openai', apiKey.trim())

        // Update global settings to reflect key stored status
        const currentSettings = globalSettingsService.getSetting('transcription')
        await globalSettingsService.setSetting('transcription', {
          ...currentSettings,
          openaiApiKeyStored: true
        })

        return { success: true }
      } catch (error) {
        if (error instanceof ApiKeyEncryptionUnavailableError) {
          return { success: false, error: error.message }
        }
        logger.error('Failed to store API key', error instanceof Error ? error : undefined)
        return {
          success: false,
          error: 'Failed to store API key'
        }
      }
    }
  )

  /**
   * Check if API key exists
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.HAS_API_KEY,
    async (): Promise<boolean> => {
      try {
        const key = await apiKeyService.getKey('openai')
        return key !== null
      } catch {
        return false
      }
    }
  )

  /**
   * Remove stored API key
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.CLEAR_API_KEY,
    async (): Promise<{ success: boolean; error?: string }> => {
      try {
        await apiKeyService.clearKey('openai')

        // Update global settings
        const currentSettings = globalSettingsService.getSetting('transcription')
        await globalSettingsService.setSetting('transcription', {
          ...currentSettings,
          openaiApiKeyStored: false
        })

        return { success: true }
      } catch (error) {
        logger.error('Failed to clear API key', error instanceof Error ? error : undefined)
        return {
          success: false,
          error: 'Failed to clear API key'
        }
      }
    }
  )

  /**
   * Ensure whisper.cpp binary is downloaded. A `model` fetched right after it
   * counts in the progress, so that the number only goes up.
   *
   * Streams download progress to renderer via WHISPER_DOWNLOAD_PROGRESS channel.
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.WHISPER_ENSURE_BINARY,
    async (event, model?: unknown): Promise<WhisperDownloadResult> => {
      const nextModel = WhisperModelSchema.safeParse(model).data
      const download = trackDownload()
      try {
        const path = await whisperModelManager.ensureBinary({
          onProgress: binaryProgress(progressSender(event.sender), nextModel),
          signal: download.request.controller.signal
        })
        return { success: true, path }
      } catch (error) {
        return downloadFailure(error, download.request, 'binary')
      } finally {
        download.release()
      }
    }
  )

  /**
   * Ensure a specific whisper model is downloaded
   *
   * Streams download progress to renderer via WHISPER_DOWNLOAD_PROGRESS channel.
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.WHISPER_ENSURE_MODEL,
    async (
      event,
      model: string
    ): Promise<WhisperDownloadResult> => {
      const parsed = WhisperModelSchema.safeParse(model)
      if (!parsed.success) {
        return { success: false, error: `Invalid whisper model: ${model}` }
      }

      const download = trackDownload()
      try {
        const path = await whisperModelManager.ensureModel(parsed.data, {
          onProgress: modelProgress(progressSender(event.sender), parsed.data),
          signal: download.request.controller.signal
        })
        return { success: true, path }
      } catch (error) {
        return downloadFailure(error, download.request, 'model')
      } finally {
        download.release()
      }
    }
  )

  /**
   * Cancel the running whisper binary or model download.
   *
   * The pending ensure call then resolves with `cancelled: true`; the manager
   * has deleted the partial file by then. Cancel is app-wide by design (one
   * model store per app): it stops the download of every window, not only the
   * sender's.
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.WHISPER_CANCEL_DOWNLOAD,
    async (): Promise<{ success: boolean; error?: string }> => {
      if (runningDownloads.size === 0) {
        return { success: false, error: 'No active download' }
      }
      for (const request of runningDownloads) {
        request.cancelled = true
        // Reaches the download even before the manager has registered it
        request.controller.abort()
      }
      // How many downloads the manager had registered: 0 means Cancel came
      // while it was still preparing, and only the signals above stop them
      const aborted = whisperModelManager.cancelDownloads()
      logger.info('Whisper download cancelled by user', { aborted })
      return { success: true }
    }
  )

  /**
   * List installed whisper models with info
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.WHISPER_LIST_MODELS,
    async (): Promise<{
      success: boolean
      models: Array<{ name: WhisperModel; size: number; installed: boolean }>
    }> => {
      try {
        // Populate cache by listing installed models
        await whisperModelManager.listInstalledModels()

        const models = (['tiny', 'base', 'small', 'medium', 'large'] as const).map((name) => {
          const info = whisperModelManager.getModelInfo(name)
          return { name, ...info }
        })

        return { success: true, models }
      } catch (error) {
        logger.error('Failed to list whisper models', error instanceof Error ? error : undefined)
        return { success: false, models: [] }
      }
    }
  )

  /**
   * Delete an installed whisper model
   */
  registerHandle(
    TRANSCRIPTION_CHANNELS.WHISPER_DELETE_MODEL,
    async (
      _event,
      model: string
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const parsed = WhisperModelSchema.safeParse(model)
        if (!parsed.success) {
          return { success: false, error: `Invalid whisper model: ${model}` }
        }

        await whisperModelManager.deleteModel(parsed.data)
        return { success: true }
      } catch (error) {
        logger.error('Failed to delete whisper model', error instanceof Error ? error : undefined)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to delete model'
        }
      }
    }
  )
}

