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
 * The engine is fixed for the window's life, so the first answer from the preload is kept. The bridge is
 * read from `window.api` directly rather than through `browserTabGateway`: this is asked from modules
 * every renderer test loads (the native-view geometry, the overlay guard), and a window without the
 * bridge – a unit test, the menu-layer page – is a native-view window.
 */

type EngineBridge = { readonly api?: { readonly browserTab?: { readonly engine?: () => 'view' | 'webview' } } }

let known: boolean | null = null

/**
 * Whether browser pages in this window are DOM (the `<webview>` engine).
 *
 * @returns `true` on the `<webview>` engine; `false` on the native-view engine or with no bridge
 */
export function browserPagesInDom(): boolean {
  if (known !== null) return known
  const engine = typeof window === 'undefined' ? undefined : (window as unknown as EngineBridge).api?.browserTab?.engine
  if (engine === undefined) return false
  known = engine() === 'webview'
  return known
}

/**
 * Test seam: force the answer (`true` / `false`), or forget it (`null`) so the next read asks the bridge.
 *
 * @param value - The answer to give, or `null`
 */
export function setBrowserPagesInDomForTests(value: boolean | null): void {
  known = value
}
