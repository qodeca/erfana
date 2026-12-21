// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Page full screen must end when the window leaves OS full screen (engine plan A9, G-18; macOS).
 *
 * Page full screen on the `<webview>` page host makes the `<webview>` element the window's
 * full-screen element and the OS window full screen – on macOS an animated move to its own Space.
 * When the page leaves full screen (Esc, or its own `document.exitFullscreen()`) while that animation
 * still runs, Electron leaves HTML full screen in main and the OS window leaves too, but neither
 * document is told: Electron reports a window in an HTML full-screen transition as still full
 * screen to its pages. Measured on the own engine in the Tart VM (macOS arm64), Esc or the page's
 * exit within ~0.5 s of entering: `leave-html-full-screen` fires on the guest and the window, the
 * window then gets `leave-full-screen`, and both documents keep their full-screen element for good –
 * Erfana's UI stays covered by the page, and Esc no longer reaches anything that would end it.
 * After the animation the same exits work.
 *
 * Erfana's own UI never asks for full screen (the default session denies the window's request), so
 * a full-screen element left in the window's document once the window is out of OS full screen is
 * always this stuck state. Leaving it there ends the element's full screen, and with it the
 * page's (measured: both documents leave). Neither the window's `fullscreen` grant nor forwarding
 * `leave-html-full-screen` to the element changed the stuck state (measured), so neither is added.
 * Elsewhere the documents have already left when `leave-full-screen` fires, and this does nothing.
 */
import { logger } from '../../LoggingService'

/** Leaves the window document's full screen, if it still has one; resolves to whether it did. */
export const EXIT_WINDOW_FULLSCREEN_SCRIPT =
  'document.fullscreenElement === null ? Promise.resolve(false) : document.exitFullscreen().then(() => true)'

/** The part of a main `BrowserWindow` this needs. */
export interface FullscreenExitWindow {
  on(event: 'leave-full-screen', listener: () => void): unknown
  readonly webContents: {
    isDestroyed(): boolean
    executeJavaScript(code: string): Promise<unknown>
  }
}

/**
 * After `window` leaves OS full screen, end any full screen its document still holds. `isMainWindow`
 * is asked then, not now: a window is registered as Erfana's main window after it is created.
 */
export function exitPageFullscreenWithWindow(window: FullscreenExitWindow, isMainWindow: () => boolean): void {
  window.on('leave-full-screen', () => {
    const contents = window.webContents
    if (contents.isDestroyed() || !isMainWindow()) return
    contents.executeJavaScript(EXIT_WINDOW_FULLSCREEN_SCRIPT).then(
      (left) => {
        if (left === true) logger.info('Ended page full screen left behind by the OS window')
      },
      (error: unknown) => {
        logger.warn('Could not end page full screen after the OS window left it', { error: error instanceof Error ? error.message : String(error) })
      }
    )
  })
}
