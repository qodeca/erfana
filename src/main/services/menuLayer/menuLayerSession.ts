// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The locked-down session and page settings of the menu layer's views (#530
 * plan slice 12 step 2, QG SEC-5; the image-export harness's controls,
 * `imageExport/rasterizeSession.ts`, are the precedent).
 *
 * A layer view draws only Erfana's own menus, toasts and the Select-mode
 * label, from a data-only model. It needs no network, no permission and no
 * other page:
 *
 * - its own **in-memory partition** (nothing written to disk), with a
 *   **deny-all `webRequest`** filter that admits only the layer page and its
 *   own bundle (the built renderer folder, or the dev server's own paths),
 *   installed before the first view exists;
 * - every **permission** refused, asked or checked;
 * - **sandboxed**, `contextIsolation`, no Node, no `<webview>`, no WebGL;
 * - **navigation and `window.open` refused** on every layer `webContents`.
 *
 * The page's own CSP (`menuLayer.html`, `script-src 'self'`) is the second
 * line; the session filter binds before the document request itself.
 */
import { session, type Session, type WebContents, type WebPreferences } from 'electron'
import { resolve, sep } from 'path'
import { fileURLToPath } from 'url'
import { is } from '@electron-toolkit/utils'
import { logger } from '../LoggingService'
import { redactPath } from '../../utils/redactUserInput'

/** In-memory partition (no `persist:` prefix). One per process, shared by every window's layers. */
export const MENU_LAYER_PARTITION = 'menu-layer'

/** The layer page, relative to the renderer output directory. */
export const MENU_LAYER_PAGE = 'menuLayer.html'

/** Dev-server paths the layer page fetches in development (Vite's client, sources, deps, fonts). */
const DEV_PATH_PREFIXES = ['/@vite/', '/@id/', '/@fs/', '/@react-refresh', '/src/', '/node_modules/']

/** Where the layer page is served from. */
export interface LayerUrlContext {
  /** `ELECTRON_RENDERER_URL` when the dev server serves the page, else `null`. */
  readonly devServerUrl: string | null
  /** Absolute path of the built renderer directory (`out/renderer`). */
  readonly rendererDir: string
}

function isInside(target: string, dir: string): boolean {
  const t = resolve(target)
  const d = resolve(dir)
  return t === d || t.startsWith(d + sep)
}

/**
 * May a layer view fetch `url`? Pure, so the allow-list is a table in the test.
 *
 * @param url - The request URL as Chromium reports it
 * @param context - Where the layer page is served from
 * @returns `true` to let the request through
 */
export function isAllowedLayerUrl(url: string, context: LayerUrlContext): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === 'data:') return true
  if (context.devServerUrl !== null) {
    let dev: URL
    try {
      dev = new URL(context.devServerUrl)
    } catch {
      return false
    }
    if (parsed.origin !== dev.origin) return false
    return parsed.pathname === `/${MENU_LAYER_PAGE}` || DEV_PATH_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))
  }
  if (parsed.protocol !== 'file:') return false
  try {
    const clean = new URL(parsed.href)
    clean.search = ''
    clean.hash = ''
    return isInside(fileURLToPath(clean), context.rendererDir)
  } catch {
    return false
  }
}

/** The allow-list context of the running app. */
export function layerUrlContext(rendererDir: string): LayerUrlContext {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  return { devServerUrl: is.dev && devUrl ? devUrl : null, rendererDir }
}

let prepared: Session | null = null

/**
 * The layer partition with every control installed; installed once per
 * process. Must run before the first layer view is constructed.
 *
 * @param rendererDir - Absolute path of the built renderer directory
 */
export function prepareMenuLayerSession(rendererDir: string): Session {
  if (prepared !== null) return prepared
  const layerSession = session.fromPartition(MENU_LAYER_PARTITION)
  const context = layerUrlContext(rendererDir)
  layerSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (isAllowedLayerUrl(details.url, context)) {
      callback({ cancel: false })
      return
    }
    logger.warn('Blocked request from the menu layer', { url: redactPath(details.url), resourceType: details.resourceType })
    callback({ cancel: true })
  })
  layerSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  layerSession.setPermissionCheckHandler(() => false)
  prepared = layerSession
  return layerSession
}

/**
 * `webPreferences` of a layer view.
 *
 * @param preloadPath - Absolute path to `out/preload/menuLayer.js`
 */
export function menuLayerWebPreferences(preloadPath: string): WebPreferences {
  return {
    preload: preloadPath,
    partition: MENU_LAYER_PARTITION,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    webgl: false,
    spellcheck: false,
    // A pre-warmed layer must lay out and draw at once when shown, not at the hidden-page timer rate (slice 1 probe).
    backgroundThrottling: false
  }
}

/**
 * The per-`webContents` controls the session cannot cover: no popup, and no
 * navigation away from the page it was loaded with.
 */
export function hardenLayerContents(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (url === contents.getURL()) return
    logger.warn('Blocked menu-layer navigation', { to: redactPath(url) })
    event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
}
