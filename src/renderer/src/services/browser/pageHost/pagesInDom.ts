// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether this window's browser pages are DOM – the `<webview>` engine (engine plan A3 and A7,
 * `docs/engine/plan/03-app-migration.md` § P7).
 *
 * On that engine a page is a `<webview>` in the body-level page host (`pageHostLayer.ts`), so Erfana's
 * menus, find bar, suggestions, toasts and dialogs paint ABOVE it in the DOM: no menu layer, no still
 * picture and no overlay-guard hide is needed for a browser page. On the native-view engine (stock
 * Electron, every packaged build until the switch) this reads `false`, and every surface keeps the menu
 * layer and still-picture path unchanged. HTML preview pages stay native views on both engines.
 *
 * One kind of tab stays a native view in such a window: a tab a page opened (a `_blank` link, `window.open` with
 * `noopener`) adopts Chromium's own `webContents`, which no `<webview>` can take over (owner decision A8-Q2). So a
 * surface over one tab asks {@link browserPageInDom} with that tab, never the window's answer.
 *
 * The engine is fixed for the window's life, so the first answer from the preload is kept. These are the
 * engine checks every still bypass reads (`browserStill`, `useStillSurface`, the overlay guard, the
 * splitter drag freeze). It is asked from modules every renderer test loads (the native-view geometry,
 * the overlay guard), so a window without the bridge – a unit test, a gateway mock without `engine`, the
 * menu-layer page – reads as a native-view window, and that answer is not kept.
 */
import { browserTabGateway } from '../../browserTabGateway'
import { pageHostLayer } from './pageHostLayer'

let known: boolean | null = null
let forced = false

/**
 * Whether browser pages in this window are DOM (the `<webview>` engine).
 *
 * @returns `true` on the `<webview>` engine; `false` on the native-view engine or with no bridge
 */
export function browserPagesInDom(): boolean {
  if (known !== null) return known
  let engine: unknown
  try {
    engine = browserTabGateway.engine()
  } catch {
    // No bridge (or a mock without `engine`): a native-view window, asked again next time.
    return false
  }
  if (engine !== 'webview' && engine !== 'view') return false
  known = engine === 'webview'
  return known
}

/**
 * Whether `tabId`'s page is DOM: the page host holds its `<webview>`. `false` for a tab a page opened, a native view
 * drawn above everything in the window's DOM.
 *
 * @param tabId - The tab, or `null` while its panel has none yet (then the window's answer)
 */
export function browserPageInDom(tabId: string | null): boolean {
  return browserPagesInDom() && (forced || tabId === null || pageHostLayer.hosts(tabId))
}

/**
 * Test seam: force the answer (`true` / `false`), or forget it (`null`) so the next read asks the bridge.
 *
 * @param value - The answer to give, or `null`
 */
export function setBrowserPagesInDomForTests(value: boolean | null): void {
  known = value
  forced = value !== null
}
