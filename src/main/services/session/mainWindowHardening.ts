// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Main-window hardening (engine plan S2, `docs/engine/plan/04-security.md` § 4.1–4.2; tests G-12, G-14).
 *
 * The main window holds the app's privileges, so the `<webview>` gate (§ 4.3) relies on two facts: the main
 * window has exactly one frame, and no other `webContents` can attach a guest. Electron's attach event carries
 * only the sender, not the frame that asked, so a sub-frame in the host would be indistinguishable from the app.
 * These controls hold on stock Electron 44 too; `webviewTag` itself is decided by the engine selector.
 *
 * - The renderer's CSP (`src/renderer/index.html`) has `frame-src 'none'` and an explicit `object-src 'self'`.
 * - The main window's preferences are written out, not left to Electron's defaults.
 * - The main window refuses every sub-frame navigation, and every `webContents` that is not the main window refuses
 *   `will-attach-webview` (`installMainWindowHardening`).
 */
import { appWebContentsKind, type AppWindowKind } from '../../ipc/appWebContents'
import { logger } from '../LoggingService'

/**
 * The main window's security preferences, written out. They equal Electron's defaults today (sandbox on since
 * Electron 20); writing them makes a default change or an edit that drops one visible in review and in G-14.
 */
export const MAIN_WINDOW_SECURITY_PREFERENCES = Object.freeze({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false
} as const)

/** The part of a `webContents` the hardening uses. */
export interface HardenedContents {
  readonly id: number
  isDestroyed(): boolean
  on(event: 'will-frame-navigate', listener: (details: { isMainFrame: boolean; preventDefault(): void }) => void): unknown
  on(event: 'will-attach-webview', listener: (event: { preventDefault(): void }) => void): unknown
}

/** The part of `app` the hardening uses. */
export interface WebContentsCreatedSource {
  on(event: 'web-contents-created', listener: (event: unknown, contents: HardenedContents) => void): unknown
}

/**
 * App-wide, for every `webContents` as it is created. The kind is read when each event fires, not at creation:
 * the main window registers its kind after its `webContents` exists.
 *
 * - A `<webview>` may be attached only by the main window. Every other `webContents` – menu layer, PDF, preview,
 *   rasterize, popups, browser tabs, guests – refuses it. The attach gate for the main window itself is plan S4.
 * - The main window refuses every sub-frame navigation; its main frame stays with the window's own `will-navigate`
 *   lock. Other kinds keep their own guards (a browser tab's frames are the page's). Defence in depth behind the
 *   CSP: measured on Electron 44, Electron sends no `will-frame-navigate` for a scripted `data:` or `file:` frame
 *   (the CSP blocks those first) nor for an `about:srcdoc` frame, which the CSP does not cover and which still
 *   loads – a known gap, tracked in https://github.com/qodeca/erfana/issues/614 and pinned as an expected failure
 *   in `e2e/main-window-hardening.e2e.ts`.
 */
export function installMainWindowHardening(
  app: WebContentsCreatedSource,
  kindOf: (contents: HardenedContents) => AppWindowKind | null = appWebContentsKind
): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => {
      if (kindOf(contents) === 'main') return
      event.preventDefault()
      logger.warn('Refused a <webview> attach outside the main window')
    })
    contents.on('will-frame-navigate', (details) => {
      if (details.isMainFrame || kindOf(contents) !== 'main') return
      details.preventDefault()
      logger.warn('Refused a sub-frame navigation in the main window')
    })
  })
}
