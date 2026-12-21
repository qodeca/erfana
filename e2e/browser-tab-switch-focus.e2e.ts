// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Focus comes back on a tab switch (engine plan M4, row W3 `two-webviews`): with two browser editor tabs, a click on
 * the other one's editor tab and back returns focus to where it was in the first – its address bar, or the text field
 * in its page – as a web browser does.
 *
 * Runs on both page hosts (the view and the `<webview>` engine). The page's focus is read in main
 * (`webContents.isFocused()`), in the page (`document.hasFocus()`, its active element) and, on the `<webview>`
 * engine, in Erfana's window (the page element is its active element). Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserPanelUi, BrowserTabUiPage } from './pages/browser-tab-ui.page'

const WAIT_MS = 15_000

const FIELD_PAGE = `document.body.innerHTML = '<input id="f" value="page text" style="position:fixed;left:20px;top:20px;width:300px;height:40px">'; true`

/** Main: whether the tab's page holds keyboard focus. */
async function pageFocusedInMain(app: ElectronApplication, panel: BrowserPanelUi): Promise<boolean> {
  const { webContentsId } = await panel.hookTab()
  return app.evaluate(({ webContents }, id) => webContents.fromId(id)?.isFocused() ?? false, webContentsId)
}

/**
 * The page: its document has focus and its text field is the active element. On the `<webview>` engine Erfana's
 * window must also have the page element focused, or a real key goes to Erfana's own document (W3 measured that).
 */
async function fieldFocusedInPage(panel: BrowserPanelUi): Promise<boolean> {
  const inPage = await (await panel.page()).eval<boolean>(`document.hasFocus() && document.activeElement?.id === 'f'`).catch(() => false)
  if (!inPage) return false
  const engine = await panel.window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  return engine !== 'webview' || (await panel.window.evaluate(() => document.activeElement?.tagName)) === 'WEBVIEW'
}

test.describe('focus return on a browser tab switch', () => {
  // The checks read keyboard focus, which needs Erfana to be the OS's key window.
  test.use({ needsOsFocus: true, resetRendererStorage: true })

  test('the address bar and the page field get focus back after a switch to another browser tab and back', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserServers
  }) => {
    test.setTimeout(120_000)
    const ui = new BrowserTabUiPage(app, window)
    // Pinned by its tab id: `visiblePanel()` follows whichever panel is drawn.
    const tabIdA = await (await ui.openWithButton()).tabId()
    const a = new BrowserPanelUi(window, ui.panels.and(window.locator(`[data-browser-tab-id="${tabIdA}"]`)), ui.tabs)
    const url = browserServers.sites.static.url('/blank.html')
    await a.load(url)
    await a.waitForState({ committedUrl: url, loading: false })
    const pageA = await a.page()
    await pageA.waitForLoaded(url)
    await pageA.eval(FIELD_PAGE)
    await ui.openWithButton()
    await expect(ui.editorTabs).toHaveCount(2)
    const tabA = ui.editorTabs.nth(0)
    const tabB = ui.editorTabs.nth(1)
    const showA = async (): Promise<void> => {
      await tabA.click()
      await expect(a.root).toBeVisible({ timeout: WAIT_MS })
    }
    const toBAndBack = async (): Promise<void> => {
      await tabB.click()
      await expect(a.root).toBeHidden({ timeout: WAIT_MS })
      await showA()
    }
    await showA()

    // 1. The address bar, its text selected the way a click leaves it: it has focus again after the switch.
    await a.addressBar.click()
    await expect(a.addressBar).toBeFocused()
    await toBAndBack()
    await expect(a.addressBar).toBeFocused({ timeout: WAIT_MS })

    // 2. The page: Esc in the address bar sends focus there, and the page's field takes it.
    await a.addressBar.press('Escape')
    await expect.poll(() => pageFocusedInMain(app, a), { timeout: WAIT_MS }).toBe(true)
    await pageA.eval(`document.getElementById('f').focus(); true`)
    await expect.poll(() => fieldFocusedInPage(a), { timeout: WAIT_MS }).toBe(true)
    await toBAndBack()
    await expect.poll(() => pageFocusedInMain(app, a), { timeout: WAIT_MS, message: 'main: the page has focus again' }).toBe(true)
    await expect.poll(() => fieldFocusedInPage(a), { timeout: WAIT_MS, message: 'the page: its field has focus again' }).toBe(true)
    await expect(a.addressBar).not.toBeFocused()

    // 3. Twice more each way: the return holds on every switch.
    for (let round = 0; round < 2; round++) {
      await toBAndBack()
      await expect.poll(() => fieldFocusedInPage(a), { timeout: WAIT_MS }).toBe(true)
    }
    await a.addressBar.click()
    for (let round = 0; round < 2; round++) {
      await toBAndBack()
      await expect(a.addressBar).toBeFocused({ timeout: WAIT_MS })
    }
  })
})
