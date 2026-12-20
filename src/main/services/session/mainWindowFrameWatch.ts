// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Main-side watch for sub-frames in the main window (issue #614; engine plan S17 assessment,
 * `docs/security/trusted-types-assessment.md`).
 *
 * The main window is meant to hold exactly one frame: the app. The CSP's `frame-src 'none'` stops a frame that
 * loads a URL, but not two kinds a script in the main window can still make, both with the app's own origin
 * (measured on Electron 44.9.3): an `<iframe srcdoc>` and an `<iframe>` with no `src` (`about:blank`), into which
 * the parent can add a `'self'` script. Electron sends `will-frame-navigate` for neither, but it does send
 * `frame-created` for both, before the frame's own scripts run.
 *
 * This watch logs each sub-frame of the main window, without its URL: only whether its origin is the app's own,
 * opaque or another one. Without the `<webview>` tag every sub-frame is foreign, so it logs a warning; with the tag
 * on (Erfana's own engine) a `<webview>` guest also arrives as a sub-frame, looking exactly like a `srcdoc` frame at
 * creation, so it logs at info level. Telling a guest from a foreign frame belongs to the attach gate (engine plan S4).
 *
 * DETECTION ONLY, NOT A BOUNDARY. Electron has no API to destroy a sub-frame. Removing it would mean running page
 * script from main (`executeJavaScript`), which the #499 guard in `cdpSendCommandGuard.test.ts` forbids outside the
 * test hooks; that trade is the owner's call (see the assessment). The boundaries stay the Markdown sanitizer,
 * `script-src 'self'` and the renderer lint guards.
 */
import { logger } from '../LoggingService'

/** The part of a `WebFrameMain` the watch uses. */
export interface WatchedFrame {
  readonly origin: string
  readonly detached: boolean
  isDestroyed(): boolean
}

/** The part of the main window's `webContents` the watch uses. */
export interface FrameWatchContents {
  readonly mainFrame: WatchedFrame
  on(event: 'frame-created', listener: (event: unknown, details: { frame: WatchedFrame | null | undefined }) => void): unknown
}

export interface FrameWatchOptions {
  /** True when the main window has the `<webview>` tag: a guest also arrives as a sub-frame. */
  readonly webviewTag: boolean
}

/** The origin class logged instead of the origin itself (no project paths or page addresses in the log). */
export type FrameOriginKind = 'app' | 'opaque' | 'other'

/** Classify `origin` against the app's own origin. */
export function frameOriginKind(origin: string, appOrigin: string): FrameOriginKind {
  if (origin === 'null' || origin === '') return 'opaque'
  return origin === appOrigin ? 'app' : 'other'
}

/**
 * Watch the main window's `webContents` for sub-frames and log each one.
 *
 * @param contents - The main window's `webContents`.
 * @param options - Whether the window has the `<webview>` tag.
 */
export function installMainWindowFrameWatch(contents: FrameWatchContents, options: FrameWatchOptions): void {
  contents.on('frame-created', (_event, details) => {
    const frame = details?.frame
    // The first frame-created is the main frame itself.
    if (!frame || frame === contents.mainFrame || frame.isDestroyed() || frame.detached) return
    const originKind = frameOriginKind(frame.origin, contents.mainFrame.origin)
    if (options.webviewTag) {
      logger.info('Sub-frame created in the main window (webview host)', { originKind })
    } else {
      logger.warn('Unexpected sub-frame created in the main window', { originKind })
    }
  })
}
