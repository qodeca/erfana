// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser, renderer UI (spec 025 commit 17): the New browser tab
 * tool, the navigation row and address bar, the empty tab, several tabs, the
 * toolbar's Tab order, and the native-view guard with settings and a toast
 * over a browser tab (left from commit 16).
 *
 * Driven through Erfana's DOM (`BrowserTabUiPage`); main-side facts through
 * the test hooks. Condition-based waits only.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'
import { SEARCH_URL_PREFIX } from '../src/shared/browser/addressInput'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { ProjectTreePage } from './pages/project-tree.page'
import { appTooltip, expectAppTooltipFor } from './utils/appTooltip'

/** Where the lead's visual check finds the panel screenshot (not committed). */
const SCREENSHOT_DIR = path.join(__dirname, '..', 'test-results', 'browser-tab-ui')

test.describe('built-in browser tab UI', () => {
  test('025-AC-001 the New browser tab button opens an empty tab with the address bar focused', async ({
    appWithTestProject,
    windowWithTestProject
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    for (let round = 1; round <= 2; round++) {
      const panel = await ui.openWithButton()
      await expect(ui.editorTabs).toHaveCount(round)
      await expect(panel.addressBar).toBeFocused()
      await expect(panel.addressBar).toHaveValue('')
      await expect(panel.emptyHint).toBeVisible()
      await expect(ui.editorTabs.nth(round - 1)).toContainText('New browser tab')
    }
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
    await windowWithTestProject.screenshot({ path: path.join(SCREENSHOT_DIR, 'empty-tab.png') })
  })

  test('#530 UAT 1 the New browser tab button is a globe with a plus in a box the Home tab\'s height, with the app tooltip on focus and hover', async ({
    appWithTestProject,
    windowWithTestProject: window
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, window)
    const button = ui.newTabButton
    await expect(button).toBeVisible()
    // lucide has no globe-plus: a globe with a small plus badge, icon only.
    await expect(button.locator('svg.lucide-globe')).toBeVisible()
    await expect(button.locator('.erf-brw-newtab__badge svg.lucide-plus')).toBeVisible()
    await expect(button).toHaveText('')
    // UAT U1 (`BrowserTab.css`): a square as tall as the Home tab beside it, flush with the strip – no longer the
    // first design's 32px target.
    const box = await button.boundingBox()
    const home = await window.locator('.welcome-tab').boundingBox()
    expect(home, 'the Home tab is drawn').not.toBeNull()
    expect(box?.height).toBeCloseTo(home!.height, 0)
    expect(box?.width).toBeCloseTo(box!.height, 0)
    expect(box?.y).toBeCloseTo(home!.y, 0)

    // Keyboard focus shows the tooltip at once (#newtab-focus); Esc hides it and focus stays.
    await button.focus()
    await expectAppTooltipFor(window, button, 'New browser tab')
    await window.keyboard.press('Escape')
    await expect(appTooltip(window)).toHaveCount(0)
    await expect(button).toBeFocused()
    await button.blur()

    // Hover shows it after the delay (#newtab-hover).
    await button.hover()
    await expect(appTooltip(window)).toHaveText('New browser tab')

    const panel = await ui.openWithButton()
    await expect(panel.addressBar).toBeFocused()
  })

  test('025-AC-002 typed text loads an address, a search, or is refused inline', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const port = browserServers.sites.static.httpPort

    // localhost:{port} loads over http://, and the page is shown on its area.
    await panel.load(`localhost:${port}/index.html`)
    const indexUrl = `http://localhost:${port}/index.html`
    await panel.waitForState({ committedUrl: indexUrl, loading: false })
    await (await panel.page()).waitForLoaded(indexUrl)
    await panel.waitForAttached(true)
    await expect(panel.addressBar).toHaveValue(indexUrl)
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
    await windowWithTestProject.screenshot({ path: path.join(SCREENSHOT_DIR, 'loaded-page.png') })

    // After a redirect the bar shows the final address.
    await panel.load(`localhost:${port}/__redirect?to=/page-b.html`)
    const finalUrl = `http://localhost:${port}/page-b.html`
    await panel.waitForState({ committedUrl: finalUrl, loading: false })
    await expect(panel.addressBar).toHaveValue(finalUrl)

    // A refused scheme shows the inline message and is never searched.
    await panel.load('javascript:alert(1)')
    await expect(panel.refused).toContainText("Browser tabs can't open javascript: addresses.")
    await expect(panel.addressBar).toHaveAttribute('aria-invalid', 'true')
    await panel.waitForState({ committedUrl: finalUrl })
    await panel.addressBar.press('End')
    await panel.addressBar.press('Backspace')
    await expect(panel.refused).toHaveCount(0)

    // Words become a DuckDuckGo search (the sealed network fails it; the bar names it).
    await panel.load('button padding')
    await panel.waitForState({ committedUrl: `${SEARCH_URL_PREFIX}button%20padding` })
  })

  test('025-AC-004 three browser tabs each show their own page title', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const { sites } = browserServers
    const pages = ['/index.html', '/page-b.html', '/plain.html'].map(p => sites.static.url(p))
    const titles: string[] = []
    for (const url of pages) {
      const panel = await ui.openWithButton()
      await panel.load(url)
      await panel.waitForState({ committedUrl: url, loading: false })
      const page = await panel.page()
      await page.waitForLoaded(url)
      titles.push(await page.eval<string>('document.title'))
    }
    await expect(ui.editorTabs).toHaveCount(3)
    for (const [index, title] of titles.entries()) {
      // A page without a title shows its host, never a path.
      const expected = title === '' ? sites.static.host : title
      await expect(ui.editorTabs.nth(index)).toContainText(expected)
      await expect(ui.editorTabs.nth(index)).not.toContainText('.html')
    }

    // Each tab shows its own page when selected; hidden ones are detached, not closed.
    await ui.editorTabs.first().click()
    const first = ui.visiblePanel()
    await expect(first.addressBar).toHaveValue(pages[0])
    await first.waitForAttached(true)
    expect((await ui.tabs.tabs()).filter(tab => tab.attached)).toHaveLength(1)

    // Closing an editor tab closes its tab in main.
    const before = (await ui.tabs.tabs()).length
    await ui.editorTabs.nth(1).hover()
    await ui.editorTabs
      .nth(1)
      .getByRole('button', { name: /^Close / })
      .click()
    await expect(ui.editorTabs).toHaveCount(2)
    await expect.poll(async () => (await ui.tabs.tabs()).length).toBe(before - 1)
  })

  test('025-AC-053 the toolbar\'s keys walk the navigation row in design order, reaching aria-disabled Back and Forward (QG-9 D-d)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const { sites } = browserServers
    const keyboard = windowWithTestProject.keyboard
    await panel.load(sites.static.url('/index.html'))
    await panel.waitForState({ committedUrl: sites.static.url('/index.html'), loading: false })

    // The toolbar is one Tab stop and its arrow keys walk it (#508 roving tabindex). No history: Back and Forward
    // are aria-disabled, not disabled (QG-9 D-d) – they keep focus and say why – so the stop, reached by Shift+Tab
    // from the field, is the first control, Back, and Home lands there too. A press on it does nothing.
    await panel.addressBar.focus()
    await keyboard.press('Shift+Tab')
    await expect(panel.button('Back')).toBeFocused()
    await expect(panel.button('Back')).toHaveAttribute('aria-disabled', 'true')
    await panel.rowButton('DevTools').focus()
    await keyboard.press('Home')
    await expect(panel.button('Back')).toBeFocused()
    await keyboard.press('Enter')
    await expect(panel.button('Back')).toBeFocused()
    for (const name of ['Forward', 'Reload']) {
      await keyboard.press('ArrowRight')
      await expect(panel.button(name)).toBeFocused()
    }
    await keyboard.press('ArrowRight')
    await expect(panel.addressBar).toBeFocused()
    // #530: row 1 ends at the field; every page action is on row 2, in the design's order. The field's own arrow
    // keys move its caret (QG-8 UX-01), so row 2 is walked from Select mode, and back from it to the field.
    await panel.rowButton('Select mode').focus()
    await keyboard.press('ArrowLeft')
    await expect(panel.addressBar).toBeFocused()
    await panel.rowButton('Select mode').focus()
    for (const name of [
      'Find in page',
      /^Page width: /,
      'Open last capture',
      'DevTools',
      'Open in system browser',
      'Clear data',
      'Zoom out',
      /% zoom, reset to 100%$/,
      'Zoom in'
    ]) {
      await keyboard.press('ArrowRight')
      await expect(panel.rowTwo.getByRole('button', { name, exact: typeof name === 'string' })).toBeFocused()
    }

    // With history, Back joins the order – Home lands on it – and works with Enter.
    await panel.load(sites.static.url('/page-b.html'))
    await panel.waitForState({
      committedUrl: sites.static.url('/page-b.html'),
      canGoBack: true,
      loading: false
    })
    await panel.rowButton('DevTools').focus()
    await keyboard.press('Home')
    await expect(panel.button('Back')).toBeFocused()
    await keyboard.press('Enter')
    await panel.waitForState({ committedUrl: sites.static.url('/index.html'), loading: false })
  })

  test('settings and a toast over a browser tab are visible', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const url = browserServers.sites.static.url('/index.html')
    await panel.load(url)
    await panel.waitForState({ committedUrl: url, loading: false })
    await panel.waitForAttached(true)

    // Settings: the guard hides the page, so the overlay is not painted over. A `<webview>` page stays, under the
    // overlay in the same document (engine plan A7).
    const pageInDom = await panel.pageInDom()
    const area = (await panel.placeholder.boundingBox())!
    /** Whether `x`, `y` in the window shows a `<webview>` page. */
    const showsPage = (x: number, y: number): Promise<boolean> =>
      windowWithTestProject.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName === 'WEBVIEW', [x, y] as const)
    const middle = [area.x + area.width / 2, area.y + area.height / 2] as const
    if (pageInDom) await expect.poll(() => showsPage(...middle), { message: 'the page shows before Settings' }).toBe(true)
    const tree = new ProjectTreePage(windowWithTestProject)
    await tree.openSettings()
    if (!pageInDom) await panel.waitForAttached(false)
    await expect(windowWithTestProject.getByTestId(TEST_IDS.SETTINGS_OVERLAY)).toBeVisible()
    if (pageInDom) expect(await showsPage(...middle), 'Settings lies over the page').toBe(false)
    await tree.closeSettings()
    await panel.waitForAttached(true)

    // A toast: it places itself beside the page, or the page is hidden under it.
    await windowWithTestProject.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('app:toast', {
          detail: { title: 'Over a browser tab', message: 'Visible', type: 'info', duration: 0 }
        })
      )
    )
    const toast = windowWithTestProject
      .getByTestId(`${TEST_IDS.TOAST}-info`)
      .filter({ hasText: 'Over a browser tab' })
    await expect(toast).toBeVisible()
    await expect
      .poll(async () => {
        const [box, page, hook] = [
          await toast.boundingBox(),
          await panel.placeholder.boundingBox(),
          await panel.hookTab()
        ]
        if (box === null || page === null) return false
        const overlaps =
          box.x < page.x + page.width &&
          page.x < box.x + box.width &&
          box.y < page.y + page.height &&
          page.y < box.y + box.height
        if (pageInDom) return !(await showsPage(box.x + box.width / 2, box.y + box.height / 2))
        return !overlaps || !hook.attached
      })
      .toBe(true)
  })
})
