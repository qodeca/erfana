// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { LOCAL_WHISPER } from '../../shared/constants'
import { binaryProgress, modelProgress } from './whisperSetupProgress'

const MODEL_BYTES = LOCAL_WHISPER.MODEL_SIZES.tiny
const BINARY_BYTES = 8_000_000

const at = (downloadedBytes: number, totalBytes: number) => ({
  percent: Math.round((downloadedBytes / totalBytes) * 100),
  downloadedBytes,
  totalBytes
})

describe('whisper setup progress', () => {
  it('only goes up over the two files and ends at 100 %', () => {
    const send = vi.fn()
    const binary = binaryProgress(send, 'tiny')
    for (const part of [0, 0.5, 1]) binary(at(BINARY_BYTES * part, BINARY_BYTES))
    const model = modelProgress(send, 'tiny')
    for (const part of [0, 0.5, 1]) model(at(MODEL_BYTES * part, MODEL_BYTES))

    const shown = send.mock.calls.map(([progress]) => progress)
    const percents = shown.map((progress) => progress.percent)
    expect(percents).toEqual([...percents].sort((a, b) => a - b))
    expect(percents.at(-1)).toBe(100)
    expect(new Set(shown.map((progress) => progress.totalBytes))).toEqual(new Set([BINARY_BYTES + MODEL_BYTES]))
  })

  it('counts the model alone when the binary was there already', () => {
    const send = vi.fn()
    binaryProgress(send, 'tiny')
    modelProgress(send, 'tiny')(at(MODEL_BYTES / 2, MODEL_BYTES))
    expect(send).toHaveBeenCalledWith(at(MODEL_BYTES / 2, MODEL_BYTES))
  })

  it('does not carry the binary of an earlier setup into the next one', () => {
    const send = vi.fn()
    binaryProgress(send, 'tiny')(at(BINARY_BYTES, BINARY_BYTES))
    binaryProgress(send, 'tiny')
    modelProgress(send, 'tiny')(at(0, MODEL_BYTES))
    expect(send).toHaveBeenLastCalledWith(at(0, MODEL_BYTES))
  })
})
