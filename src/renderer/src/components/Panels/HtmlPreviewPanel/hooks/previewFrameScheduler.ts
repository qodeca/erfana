// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The frame scheduler the preview's chrome uses for a focus move (issue #124,
 * part 3 §3.8): focus lands one animation frame later, once the band that
 * holds its target is mounted.
 *
 * @module previewFrameScheduler
 */

/**
 * Runs a callback on a later animation frame; returns a cancel function.
 * Injectable so tests can step frames by hand.
 */
export type PreviewFrameScheduler = (callback: () => void) => () => void

/** The production scheduler: the next animation frame. */
export const scheduleNextFrame: PreviewFrameScheduler = (callback) => {
  const id = requestAnimationFrame(() => callback())
  return () => cancelAnimationFrame(id)
}
