// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Whisper model download in Settings, for keyboard users (WCAG 2.4.3 Focus
 * Order):
 *
 * - the Download button stays focusable (aria-disabled, not disabled) while
 *   the download runs, and a Cancel button stops it;
 * - progress and errors show in the visible status and inline error, and focus
 *   is handed on when the control that held it goes away.
 *
 * Split from SettingsOverlay.test.tsx (its own mocks and a fake clock).
 */

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import { SettingsOverlay } from './SettingsOverlay'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { useGlobalSettingsStore } from '../../stores/useGlobalSettingsStore'

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('../../utils/logger', () => ({ logger: mockLogger }))

type DownloadResult = { success: boolean; path?: string; error?: string; cancelled?: boolean }
type Progress = { percent: number; downloadedBytes: number; totalBytes: number }

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

let emitProgress: (progress: Progress) => void
let binary: ReturnType<typeof deferred<DownloadResult>>
let model: ReturnType<typeof deferred<DownloadResult>>
let api: {
  ensureBinary: Mock
  ensureModel: Mock
  cancelDownload: Mock
}

const downloadButton = (): HTMLElement => screen.getByTestId('settings-btn-whisper-model')
const cancelButton = (): HTMLElement | null => screen.queryByTestId('settings-btn-whisper-cancel')
const modelStatus = (): HTMLElement => screen.getByTestId('settings-whisper-model-status')

/** Let the awaited IPC promises and the React updates after them run. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
  })
}

async function renderAndStart(): Promise<void> {
  render(<SettingsOverlay />)
  // The overlay focuses its close button once it opens; start after that
  await waitFor(() => expect(screen.getByRole('button', { name: /close settings/i })).toHaveFocus())
  await flush()
  act(() => downloadButton().focus())
  fireEvent.click(downloadButton())
  await flush()
}

describe('SettingsOverlay – whisper model download', () => {
  beforeEach(() => {
    const portalRoot = document.createElement('div')
    portalRoot.setAttribute('id', 'portal-root')
    document.body.appendChild(portalRoot)

    binary = deferred<DownloadResult>()
    model = deferred<DownloadResult>()
    api = {
      ensureBinary: vi.fn(() => binary.promise),
      ensureModel: vi.fn(() => model.promise),
      cancelDownload: vi.fn().mockResolvedValue({ success: true })
    }
    ;(window as any).api = {
      transcription: {
        hasApiKey: vi.fn().mockResolvedValue(false),
        setApiKey: vi.fn().mockResolvedValue({ success: true }),
        clearApiKey: vi.fn().mockResolvedValue({ success: true })
      },
      whisper: {
        ...api,
        listModels: vi.fn().mockResolvedValue({ success: true, models: [{ name: 'base', size: 1, installed: false }] }),
        deleteModel: vi.fn().mockResolvedValue({ success: true }),
        onDownloadProgress: vi.fn((callback: (progress: Progress) => void) => {
          emitProgress = (progress) => act(() => callback(progress))
          return vi.fn()
        })
      },
      logging: {
        getLogsDir: vi.fn().mockResolvedValue('/logs'),
        openLogsFolder: vi.fn().mockResolvedValue('')
      },
      utils: {
        getPlatform: vi.fn().mockReturnValue('darwin'),
        getArch: vi.fn().mockReturnValue('arm64')
      }
    }

    useSettingsStore.setState({ isOpen: true })
    useGlobalSettingsStore.setState({
      settings: {
        logging: { level: 'info' },
        editor: { preserveLineBreaks: false },
        gitStatus: { pollingEnabled: true, pollingInterval: 5000 },
        transcription: { backend: 'local' as const, openaiApiKeyStored: false, whisperModel: 'base' as const }
      },
      isLoading: false,
      error: null,
      isInitialized: true,
      updateWhisperModel: vi.fn()
    } as never)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('keeps the Download button focusable while the download runs', async () => {
    await renderAndStart()

    expect(downloadButton()).toHaveAttribute('aria-disabled', 'true')
    expect(downloadButton()).not.toBeDisabled()
    expect(downloadButton()).toHaveFocus()
    expect(cancelButton()).not.toBeNull()

    // A second press while downloading starts nothing new
    fireEvent.click(downloadButton())
    await flush()
    expect(api.ensureBinary).toHaveBeenCalledTimes(1)
  })

  it('shows every progress update in the visible status', async () => {
    await renderAndStart()

    emitProgress({ percent: 3, downloadedBytes: 3, totalBytes: 100 })
    expect(modelStatus()).toHaveTextContent('3%')

    emitProgress({ percent: 13, downloadedBytes: 13, totalBytes: 100 })
    expect(modelStatus()).toHaveTextContent('13%')
  })

  it('cancels from the Cancel button and returns focus to Download', async () => {
    await renderAndStart()
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()

    act(() => cancelButton()!.focus())
    fireEvent.click(cancelButton()!)
    expect(api.cancelDownload).toHaveBeenCalledTimes(1)

    model.resolve({ success: false, cancelled: true, error: 'Download cancelled' })
    await flush()

    expect(screen.queryByTestId('settings-whisper-download-error')).toBeNull()
    expect(cancelButton()).toBeNull()
    expect(downloadButton()).toHaveTextContent('Download model')
    expect(downloadButton()).not.toHaveAttribute('aria-disabled')
    expect(downloadButton()).toHaveFocus()
  })

  it('sends one cancel for repeated presses and reads "Cancelling…" until the download settles', async () => {
    await renderAndStart()
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()

    act(() => cancelButton()!.focus())
    fireEvent.click(cancelButton()!)
    fireEvent.click(cancelButton()!)

    expect(api.cancelDownload).toHaveBeenCalledTimes(1)
    expect(cancelButton()).toHaveTextContent('Cancelling…')
    // aria-disabled, like Download: the button keeps the focus of the user who pressed it
    expect(cancelButton()).toHaveAttribute('aria-disabled', 'true')
    expect(cancelButton()).not.toBeDisabled()
    expect(cancelButton()).toHaveFocus()

    model.resolve({ success: false, cancelled: true, error: 'Download cancelled' })
    await flush()
    expect(cancelButton()).toBeNull()

    // The next download offers a fresh Cancel
    binary = deferred<DownloadResult>()
    model = deferred<DownloadResult>()
    fireEvent.click(downloadButton())
    await flush()
    expect(cancelButton()).toHaveTextContent(/^Cancel$/)
    expect(cancelButton()).not.toHaveAttribute('aria-disabled')
  })

  it('offers Cancel again when the cancel request itself fails', async () => {
    await renderAndStart()
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()
    api.cancelDownload.mockRejectedValueOnce(new Error('IPC channel closed'))

    act(() => cancelButton()!.focus())
    fireEvent.click(cancelButton()!)
    await flush()

    expect(mockLogger.warn).toHaveBeenCalledWith('Failed to cancel whisper download', {
      error: 'Error: IPC channel closed'
    })
    expect(cancelButton()).toHaveTextContent(/^Cancel$/)
    expect(cancelButton()).not.toHaveAttribute('aria-disabled')
    expect(cancelButton()).toHaveFocus()

    // A second press is sent this time
    fireEvent.click(cancelButton()!)
    expect(api.cancelDownload).toHaveBeenCalledTimes(2)
    expect(cancelButton()).toHaveTextContent('Cancelling…')
  })

  it('does not start the model when Cancel came during the binary step', async () => {
    await renderAndStart()
    fireEvent.click(cancelButton()!)

    // The binary finished before the cancel reached it
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()

    expect(api.ensureModel).not.toHaveBeenCalled()
    expect(cancelButton()).toBeNull()
    expect(screen.queryByTestId('settings-whisper-download-error')).toBeNull()
    expect(downloadButton()).toHaveTextContent('Download model')
  })

  it('shows a failed download inline', async () => {
    await renderAndStart()
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()
    model.resolve({ success: false, error: 'Hash mismatch' })
    await flush()

    expect(screen.getByTestId('settings-whisper-download-error')).toHaveTextContent('Hash mismatch')
    expect(downloadButton()).toHaveFocus()
  })

  it('moves focus to the model select once the model is ready and the buttons are gone', async () => {
    await renderAndStart()
    binary.resolve({ success: true, path: '/bin/whisper' })
    await flush()
    model.resolve({ success: true, path: '/models/base.bin' })
    await flush()

    expect(screen.queryByTestId('settings-btn-whisper-model')).toBeNull()
    expect(screen.getByTestId('settings-select-whisper-model')).toHaveFocus()
  })
})
