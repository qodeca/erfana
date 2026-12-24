// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The main window's browser engine for this run, and the `<webview>` page host's wiring when it is
 * `'webview'` (engine plan A3). Chosen once – `webviewTag` is a window preference – by
 * `selectEngine` (`../surface/engineSelector.ts`): today only an unpackaged own-engine run with
 * `ERFANA_BROWSER_ENGINE=webview` gets it.
 */
import { app, type WebContents, type WebPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import { BROWSER_ENGINE_WEBVIEW_ARG } from '../../../../shared/ipc/browser-tab-channels'
import { appWebContentsKind } from '../../../ipc/appWebContents'
import { logger } from '../../LoggingService'
import { engineIdentity } from '../../engine/engineIdentity'
import { browserSessionRegistry } from '../browserSessionRegistry'
import { selectEngine, type EngineChoice } from '../surface/engineSelector'
import { installWebviewAttachGuard } from './attachGuard'
import { AttachTickets } from './attachTickets'
import type { WebviewTicketProfile } from '../BrowserTabService'

let choice: EngineChoice | null = null
let tickets: AttachTickets<WebviewTicketProfile, WebContents> | undefined

/** This run's engine for main windows (chosen and logged once). */
export function browserEngine(): EngineChoice {
  if (choice === null) {
    choice = selectEngine({ identity: engineIdentity(), platform: process.platform, isPackaged: app.isPackaged, env: process.env })
    if (choice.engine === 'webview') logger.info('Browser pages use the <webview> page host', { reason: choice.reason })
  }
  return choice
}

/**
 * Whether main windows get `webviewTag`: only when the engine is `'webview'` AND the attach guard
 * is installed ({@link installWebviewHost}). A window must never allow `<webview>` without the guard,
 * so a missing install fails closed (logged) instead of opening an unguarded page host.
 */
export function webviewTagEnabled(): boolean {
  if (browserEngine().engine !== 'webview') return false
  if (tickets !== undefined) return true
  logger.error('The <webview> attach guard is not installed; main windows open without <webview>')
  return false
}

/**
 * The main window's preferences for the `<webview>` host (`on`: {@link webviewTagEnabled}). The engine hands a
 * `<webview>` page's full screen on to its window, which must not grow with it: page full screen fills the page
 * area only (OD-4). A native page view says so in its own preferences (`browserWebPreferences.ts`).
 */
export function webviewWindowPreferences(on: boolean): Pick<WebPreferences, 'webviewTag' | 'disableHtmlFullscreenWindowResize'> {
  return { webviewTag: on, disableHtmlFullscreenWindowResize: on }
}

/** The main window's extra preload arguments for the engine: the renderer is told `'webview'` only when the tag is on. */
export function browserEngineArgs(): string[] {
  return webviewTagEnabled() ? [BROWSER_ENGINE_WEBVIEW_ARG] : []
}

/**
 * The attach tickets of the `<webview>` page host, with the app-wide attach guard installed on first
 * call; `undefined` on the native-view engine. Call before the first main window exists.
 */
export function installWebviewHost(): AttachTickets<WebviewTicketProfile, WebContents> | undefined {
  if (browserEngine().engine !== 'webview') return undefined
  if (tickets !== undefined) return tickets
  const issued = new AttachTickets<WebviewTicketProfile, WebContents>({ newId: randomUUID, setTimer: setTimeout, clearTimer: clearTimeout })
  installWebviewAttachGuard(app as unknown as Parameters<typeof installWebviewAttachGuard>[0], {
    tickets: issued,
    isMainHost: (contents) => appWebContentsKind(contents as unknown as WebContents) === 'main',
    expectWebview: (session) => browserSessionRegistry.expectWebview(session),
    platform: process.platform,
    defer: (run) => setImmediate(run)
  })
  tickets = issued
  return tickets
}
