// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Waits until what is on the page now has been drawn, before work that stops
 * the window.
 *
 * @module components/Panels/afterPaint
 */

/** A window that is hidden draws no frame: then there is nothing to wait for. */
export const NO_FRAME_MS = 250

/** Resolves after the next frame is drawn, or after {@link NO_FRAME_MS} without one. Never rejects. */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    const noFrame = setTimeout(resolve, NO_FRAME_MS)
    // A frame callback runs before the drawing; the timer in it, after
    requestAnimationFrame(() => {
      clearTimeout(noFrame)
      setTimeout(resolve, 0)
    })
  })
}
