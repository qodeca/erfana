// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The only construction site of a browser page view's `WebPreferences`
 * (spec 025, 025-NFR-001; solution design § 3.2; spec change S-3).
 *
 * Every security-relevant key is pinned on a frozen literal, so a review reads
 * the whole isolation posture in one place and a change is a diff. The
 * constructed value is compared with the literal by
 * `browserWebPreferences.test.ts`: {@link buildBrowserWebPreferences} adds the
 * session and nothing else, so a key slipped in at the construction site fails
 * that test.
 *
 * There is **no `preload`** and no `enableBlinkFeatures` key: the page runs no
 * Erfana code and reaches no IPC (025-NFR-001). `devTools` is on for
 * 025-FR-013. Spell check is on everywhere (owner decision 2026-12-25, S-4):
 * Linux has no OS checker, so Chromium fetches a word list there.
 */
import type { Session, WebPreferences } from 'electron'

/** The 025-NFR-001 keys plus the S-3 additions, spell check on. */
export const BROWSER_WEB_PREFERENCES = Object.freeze({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  nodeIntegrationInWorker: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  experimentalFeatures: false,
  navigateOnDragDrop: false,
  safeDialogs: true,
  devTools: true,
  disableHtmlFullscreenWindowResize: true,
  focusOnNavigation: false,
  autoplayPolicy: 'document-user-activation-required',
  backgroundThrottling: true,
  images: true,
  javascript: true,
  spellcheck: true
} as const)

/** The pinned literal for a platform – the same one on every platform today. */
export function browserWebPreferencesFor(_platform: NodeJS.Platform): typeof BROWSER_WEB_PREFERENCES {
  return BROWSER_WEB_PREFERENCES
}

/** The `WebPreferences` of a browser page view in `session`: the pinned literal plus the session. */
export function buildBrowserWebPreferences(session: Session, platform: NodeJS.Platform): WebPreferences {
  return { ...browserWebPreferencesFor(platform), session }
}

/**
 * The `WebContentsView` options around a page-opened `webContents` (a
 * `window.open` popup, or a `target=_blank` page Erfana adopts as a tab).
 *
 * Electron applies a view's `webPreferences` to an existing `webContents` it
 * wraps (`WebContents::CreateFromWebPreferences` → `SetFromDictionary`), and
 * that call **resets every key to Electron's default first**. A view built
 * with `{ webContents }` alone therefore throws away the frozen settings the
 * window-open handler gave the page: `safeDialogs` falls back to `false`,
 * `autoplayPolicy` to `no-user-gesture-required` and
 * `disableHtmlFullscreenWindowResize` to `false`. Passing the pinned literal
 * again keeps them. The session is not given: an existing `webContents` keeps
 * its own (the opener's).
 *
 * @param contents - The page-opened `webContents`
 * @param platform - The OS
 * @returns The options for `new WebContentsView(…)`
 */
export function adoptedBrowserViewOptions<T>(
  contents: T,
  platform: NodeJS.Platform
): { webContents: T; webPreferences: WebPreferences } {
  return { webContents: contents, webPreferences: { ...browserWebPreferencesFor(platform) } }
}
