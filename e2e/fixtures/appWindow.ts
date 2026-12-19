// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The launched app's own window – the page every test drives.
 *
 * `ElectronApplication.firstWindow()` is not that page. Playwright lists every
 * `webContents` as a window, and where the menu layer runs (macOS and Linux by
 * default, `ERFANA_MENU_LAYER=1` anywhere – #530 slice 12) each app window
 * builds two layer views (`menuLayer.html?surface=menu|toast`) as it opens.
 * Which of the three Playwright reports first is a race: on Linux a layer view
 * often won, and a test then waited for the activity bar in a transparent
 * layer page that never draws one (#530 test phase: 20 failures, among them
 * every spec that launches the app itself without the fixtures' env).
 *
 * {@link appWindow} waits for the window that loaded the renderer's entry page
 * instead. A page's URL is read on every poll, so a window that reports
 * `about:blank` before its first navigation is found once it navigates.
 *
 * It also gives that window at least the size the app asks for
 * ({@link APP_WINDOW_SIZE}). A screen smaller than that makes the OS shrink the
 * window – a 1280-px-wide Windows host got 1280 × 900 – and the layout then
 * differs from every CI run (xvfb is 1920 × 1080): the status bar sheds parts
 * of the violet label and a tooltip lands over the address bar
 * (browser-pick-mode.e2e.ts:145 and :337, browser-pick-ui.e2e.ts:130 failed
 * 3 of 3 at 1280 px and passed 9 of 9 at 1400 px, same position). The OS lets
 * a program size a window past the screen, so this needs no bigger display.
 */

import { expect, type ElectronApplication, type Page } from '@playwright/test'

/** How long a launched app gets to open its window. */
export const APP_WINDOW_TIMEOUT_MS = 30_000

/** The size the app opens its window at (`createWindow` in src/main/index.ts). */
export const APP_WINDOW_SIZE = { width: 1400, height: 900 } as const

/** The renderer entry page an app window loads (`out/renderer/index.html`); every other page is a view or a helper window. */
const APP_ENTRY = /\/renderer\/index\.html$/

/**
 * Whether `page` is an app window, not a menu-layer view, a browser tab, a
 * preview page or a helper window.
 *
 * @param page - A page of the launched app
 * @returns `true` for an app window
 */
export function isAppWindow(page: Page): boolean {
  const url = page.url()
  const end = url.search(/[?#]/)
  return APP_ENTRY.test(end === -1 ? url : url.slice(0, end))
}

/**
 * The app's first window, once it exists – use it wherever `firstWindow()`
 * meant "the app".
 *
 * @param app - The launched app
 * @param timeout - How long to wait for the window, ms
 * @returns The app window's page
 * @throws When no app window opened within `timeout`
 */
export async function appWindow(app: ElectronApplication, timeout: number = APP_WINDOW_TIMEOUT_MS): Promise<Page> {
  let found: Page | undefined
  await expect
    .poll(() => (found = app.windows().find(isAppWindow)) !== undefined, {
      timeout,
      message: 'the app window (renderer/index.html) opened'
    })
    .toBe(true)
  await app.evaluate(async ({ BrowserWindow }, size) => {
    await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || !/\/renderer\/index\.html(?:[?#]|$)/.test(win.webContents.getURL())) continue
      const [width, height] = win.getSize()
      if (width < size.width || height < size.height) win.setSize(Math.max(width, size.width), Math.max(height, size.height))
    }
  }, APP_WINDOW_SIZE)
  return found as Page
}
