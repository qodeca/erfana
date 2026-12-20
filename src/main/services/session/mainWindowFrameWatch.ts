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
 * opaque or another one – a warning without the `<webview>` tag, info with it (Erfana's own engine). Then it removes
 * the frame: it runs one fixed script in the new frame (`REMOVE_SUBFRAME_SCRIPT`) that takes the frame's own
 * `<iframe>` element out of the page. Measured on Electron 44.9.3, stock 46.0.0-beta.6 and the erfana-engine 46
 * build (Windows, 5 runs each, a `srcdoc` frame with an inline script and an empty frame): both frames were gone and
 * neither script ran; the Mac agent measured 15/15 on 44.9.3.
 *
 * `<webview>` guests are kept. On 44 and stock 46 a `<webview>` has an inner `<iframe>` in its shadow root, which
 * arrives here as a sub-frame like any other; the script leaves a frame whose element sits in a `<webview>`'s shadow
 * root (a page cannot fake that: `attachShadow` refuses an unknown `webview` element, and `webview` is not a valid
 * custom element name). On the erfana-engine 46 build a `<webview>` sends no `frame-created` at all. Measured: the
 * guest survived in every run on all three engines; removing its inner frame kills it.
 *
 * The script reads and calls only the NEW frame's own built-ins (its `Node`, `Element` and `ShadowRoot`
 * prototypes), which no page script has touched yet, so a main-world script that patched the parent's prototypes
 * (`remove`, `getRootNode`, `host`) cannot stop the removal or fake a `<webview>`.
 *
 * NOT A FULL BOUNDARY. The parent page can still reach the frame's first, empty document in the same task that
 * created it, before `frame-created` reaches main – with the parent's own powers only. The boundaries stay the
 * Markdown sanitizer, `script-src 'self'` and the renderer lint guards. Running page script from main is the one
 * named exception to the #499 guard (`cdpSendCommandGuard.test.ts`), owner-approved 2026-12-20 for this call only.
 */
import { logger } from '../LoggingService'

/** The part of a `WebFrameMain` the watch uses. */
export interface WatchedFrame {
  readonly origin: string
  readonly detached: boolean
  isDestroyed(): boolean
  executeJavaScript(code: string): Promise<unknown>
}

/**
 * Run in the new sub-frame: take its own frame element out of the parent page, unless that element is a
 * `<webview>`'s inner frame. Every call and getter comes from the frame's own realm (see the module comment).
 * Returns what it did; the promise of a removed frame may never settle, so nothing waits on it.
 */
export const REMOVE_SUBFRAME_SCRIPT = `(() => {
  const el = window.frameElement;
  if (el === null) return 'no-element';
  const root = Node.prototype.getRootNode.call(el);
  const ownerDocument = Object.getOwnPropertyDescriptor(Node.prototype, 'ownerDocument').get.call(el);
  if (root !== ownerDocument) {
    const host = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'host').get.call(root);
    if (Object.getOwnPropertyDescriptor(Element.prototype, 'localName').get.call(host) === 'webview') return 'webview';
  }
  Element.prototype.remove.call(el);
  return 'removed';
})()`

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
 * Watch the main window's `webContents` for sub-frames: log each one, then remove it (a `<webview>`'s inner frame
 * excepted).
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
    removeSubFrame(frame)
  })
}

/** Run the removal in `frame`; a refusal is logged, a removed frame's promise is left to Electron. */
function removeSubFrame(frame: WatchedFrame): void {
  try {
    frame.executeJavaScript(REMOVE_SUBFRAME_SCRIPT).then(
      (result) => {
        if (result === 'no-element') logger.warn('Main-window sub-frame could not be removed: no frame element')
      },
      () => logger.warn('Main-window sub-frame removal did not run')
    )
  } catch {
    logger.warn('Main-window sub-frame removal did not run')
  }
}
