// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the transcription dialog tells the user: the advice under an error, the
 * time that is left, and whether the file is audio or video. The states and
 * buttons are in `TranscriptionDialog.test.tsx`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ErrorCode } from '../../../../shared/errors'
import { TEST_IDS } from '../../constants/testids'
import { useGlobalSettingsStore } from '../../stores/useGlobalSettingsStore'
import { useTranscriptionStore } from '../../stores/useTranscriptionStore'
import { TranscriptionDialog } from './TranscriptionDialog'

vi.mock('../../hooks/useImport', () => ({ triggerOrganizePrompt: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../context/TerminalPortalContext', () => ({ useTerminalPortalOptional: () => null }))

const start = useTranscriptionStore.getState()

beforeEach(() => {
  const portal = document.createElement('div')
  portal.id = 'portal-root'
  document.body.append(portal)
})

afterEach(() => {
  document.getElementById('portal-root')?.remove()
  useTranscriptionStore.setState(start, true)
  useGlobalSettingsStore.setState({ settings: null })
})

/** The dialog open on `fileName`, in `state`. */
function open(state: Record<string, unknown> = {}, fileName = 'talk.mp3'): void {
  useTranscriptionStore.setState({ isDialogOpen: true, filePath: `/project/${fileName}`, fileName, ...state })
  render(<TranscriptionDialog />)
}

/** The words of the error box after `errorCode` on `backend`. */
function errorBox(errorCode: string, backend: 'openai' | 'local' = 'openai'): string | null {
  useGlobalSettingsStore.setState({ settings: { transcription: { backend } } as never })
  open({ error: 'It failed.', result: { success: false, error: 'It failed.', errorCode } })
  return screen.getByTestId(TEST_IDS.TRANSCRIPTION_ERROR).textContent
}

/** The dialog with `etaSeconds` left. */
const openWithEta = (etaSeconds: number): void => open({ isTranscribing: true, progress: { phase: 'Transcribing', percent: 40, etaSeconds } })

describe('TranscriptionDialog – the advice under an error', () => {
  it('no API key: sends the user to Settings', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_NO_API_KEY)).toBe('It failed.Add your OpenAI API key in Settings.')
  })

  it('no API key with the local model: says nothing about a key it does not use', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_NO_API_KEY, 'local')).toBe('It failed.')
  })

  it('a refused API key: asks to check it', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_INVALID_API_KEY)).toBe('It failed.Check your API key in Settings.')
  })

  it('a refused API key with the local model: says nothing about a key it does not use', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_INVALID_API_KEY, 'local')).toBe('It failed.')
  })

  it('a network error: asks to check the connection', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_NETWORK_ERROR)).toBe('It failed.Check your internet connection and try again.')
  })

  it('a network error with the local model: asks to check the model, not the connection', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_NETWORK_ERROR, 'local')).toBe('It failed.Check the local whisper model is downloaded in Settings.')
  })

  it('too many requests: asks to wait', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_RATE_LIMITED)).toBe('It failed.Wait a moment and try again.')
  })

  it('a file that is no audio: names the format', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_INVALID_AUDIO)).toBe('It failed.Ensure the file is a valid audio file in a supported format.')
  })

  it('a timeout: proposes a shorter recording', () => {
    expect(errorBox(ErrorCode.TRANSCRIPTION_TIMEOUT)).toBe('It failed.The file may be too large. Try a shorter recording.')
  })

  it('a video with no sound: says why it cannot be transcribed', () => {
    expect(errorBox(ErrorCode.VIDEO_NO_AUDIO_TRACK)).toBe('It failed.This video has no audio track. Only videos with audio can be transcribed.')
  })

  it('a video whose sound cannot be read: says the file may be damaged', () => {
    expect(errorBox(ErrorCode.VIDEO_EXTRACTION_FAILED)).toBe('It failed.Audio extraction failed. The video file may be corrupted.')
  })

  it('no ffmpeg: asks to install the app again', () => {
    expect(errorBox(ErrorCode.VIDEO_FFMPEG_UNAVAILABLE)).toBe('It failed.Video import requires ffmpeg. Please reinstall the application.')
  })

  it('an error with no known advice: shows the error alone', () => {
    expect(errorBox('SOMETHING_ELSE')).toBe('It failed.')
  })
})

describe('TranscriptionDialog – the time that is left', () => {
  it('under a minute: seconds', () => {
    openWithEta(30)
    expect(screen.getByText('Estimated time remaining: ~30s')).toBeInTheDocument()
  })

  it('under an hour: minutes and seconds', () => {
    openWithEta(135)
    expect(screen.getByText('Estimated time remaining: ~2m 15s')).toBeInTheDocument()
  })

  it('a whole number of minutes: no seconds', () => {
    openWithEta(120)
    expect(screen.getByText('Estimated time remaining: ~2m')).toBeInTheDocument()
  })

  it('an hour or more: hours and minutes', () => {
    openWithEta(3900)
    expect(screen.getByText('Estimated time remaining: ~1h 5m')).toBeInTheDocument()
  })

  it('a whole number of hours: no minutes', () => {
    openWithEta(7200)
    expect(screen.getByText('Estimated time remaining: ~2h')).toBeInTheDocument()
  })

  it('nothing left: no time line', () => {
    openWithEta(0)
    expect(screen.queryByText(/Estimated time remaining/)).toBeNull()
  })
})

describe('TranscriptionDialog – the file and the buttons', () => {
  it('a video, also with a capital extension, is named as one', () => {
    open({}, 'Talk.MP4')
    expect(screen.getByRole('dialog', { name: 'Transcribe video' })).toBeInTheDocument()
  })

  it('Start sends the chosen language and keeps it for the next file', () => {
    const startTranscription = vi.fn()
    open({ startTranscription, lastLanguage: 'de' })
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'pl' } })
    fireEvent.click(screen.getByTestId(TEST_IDS.TRANSCRIPTION_BTN_START))
    expect(startTranscription).toHaveBeenCalledExactlyOnceWith('pl')
    expect(useTranscriptionStore.getState().lastLanguage).toBe('pl')
  })

  it('Retry after an error starts again in the same language', () => {
    const startTranscription = vi.fn()
    open({ startTranscription, lastLanguage: 'de', error: 'It failed.' })
    fireEvent.click(screen.getByTestId(TEST_IDS.TRANSCRIPTION_BTN_RETRY))
    expect(startTranscription).toHaveBeenCalledExactlyOnceWith('de')
  })
})
