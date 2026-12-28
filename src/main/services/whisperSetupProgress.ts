// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One progress for a first-time Whisper setup.
 *
 * It fetches two files in two requests: the small whisper.cpp binary, then the
 * model. Each file counts from 0 to 100 %, so the number on screen went back
 * when the model began. Here both count towards the size of the two together.
 */
import { LOCAL_WHISPER } from '../../shared/constants'
import type { WhisperModel } from '../../shared/ipc/transcription-schema'
import type { ProgressCallback } from './WhisperModelManager'

/** Size of the binary the last setup fetched, until its model download takes it over. */
let fetchedBinaryBytes = 0

function overall(downloadedBytes: number, totalBytes: number): Parameters<ProgressCallback>[0] {
  const percent = Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
  return { percent, downloadedBytes, totalBytes }
}

/**
 * Progress of the binary download.
 *
 * @param send - Gets the progress to show
 * @param model - The model fetched right after it; without one the binary counts alone
 */
export function binaryProgress(send: ProgressCallback, model?: WhisperModel): ProgressCallback {
  fetchedBinaryBytes = 0
  if (model === undefined) return send
  return ({ downloadedBytes, totalBytes }) => {
    fetchedBinaryBytes = Math.max(totalBytes, downloadedBytes)
    send(overall(downloadedBytes, fetchedBinaryBytes + LOCAL_WHISPER.MODEL_SIZES[model]))
  }
}

/** Progress of the model download; goes on from the binary when this setup fetched one. */
export function modelProgress(send: ProgressCallback, model: WhisperModel): ProgressCallback {
  const before = fetchedBinaryBytes
  fetchedBinaryBytes = 0
  if (before === 0) return send
  return ({ downloadedBytes }) =>
    send(overall(before + downloadedBytes, before + LOCAL_WHISPER.MODEL_SIZES[model]))
}
