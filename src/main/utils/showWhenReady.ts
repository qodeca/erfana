// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
import type { BrowserWindow } from 'electron'

/**
 * Show a window that was created hidden, once: at its first drawn frame, or when its page has loaded if that
 * comes first.
 *
 * The first frame alone is not enough. On a computer that draws without a graphics card, Chromium may draw no frame
 * for a hidden window: `ready-to-show` then waits for a frame, the frame waits for the window to show, and the app
 * runs with no window (#722). A shown window always draws. Until it does, the window has its `backgroundColor`.
 *
 * @param window - A window created with `show: false`, before its page is loaded
 */
export function showWhenReady(window: BrowserWindow): void {
  let shown = false
  const show = (): void => {
    if (shown || window.isDestroyed()) return
    shown = true
    window.show()
  }
  window.on('ready-to-show', show)
  window.webContents.on('did-finish-load', show)
}
