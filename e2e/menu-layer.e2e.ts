// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Erfana's menus, toasts and the Select label over a LIVE page (#530 plan
 * slice 12, design D14): drawn in the window's menu layer – transparent
 * views above the page – so the page under them stays attached, painted and
 * running, never swapped for its still picture.
 *
 * The suite runs with the layer off (`buildAppEnv`); this file turns it on.
 * It is built for macOS and Linux (plan addendum: both GO); Windows keeps the
 * DOM path over the still picture and is not run here.
 *
 * Only a native page view needs the layer: an HTML preview, and a browser tab a page opened (every other browser
 * page is a `<webview>` under Erfana's own DOM). So every tab here is opened by a page.
 *
 * The layer views have no Playwright page: they are read and driven through
 * main's `menuLayer` test hook (`MenuLayerPage`). Condition-based waits only.
 */
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage, type BrowserPanelUi } from './pages/browser-tab-ui.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { MenuLayerPage, LAYER_WAIT_MS } from './pages/menu-layer.page'
import { PickFlow, selectLabel } from './pages/browser-pick-flow.page'
import { BrowserSendUi } from './pages/browser-send.page'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

/** The narrow tab of the design's #browser-narrow frame: row 2 moves actions into "…". */
const NARROW_TAB_PX = 400

interface Box {
  x: number
  y: number
  width: number
  height: number
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('element has no box')
  return box
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

async function loadPage(panel: BrowserPanelUi, url: string): Promise<void> {
  await panel.load(url)
  await panel.waitForState({ committedUrl: url, loading: false })
  const page = await panel.page()
  await page.waitForLoaded(url)
  await page.waitForInputReady()
}

/** The animation fixture's mover, as the page paints it now: it changes while the page runs. */
async function moverTransform(panel: BrowserPanelUi): Promise<string> {
  const page = await panel.page()
  return page.eval<string>(`getComputedStyle(document.getElementById('mover')).transform`)
}

/** The page keeps running: the mover's transform changes. */
async function expectPageRunning(panel: BrowserPanelUi): Promise<void> {
  const before = await moverTransform(panel)
  await expect.poll(() => moverTransform(panel), { timeout: LAYER_WAIT_MS, message: 'the page keeps animating' }).not.toBe(before)
}

/** The page is live: attached to the window, with no still picture in the page area. */
async function expectPageLive(panel: BrowserPanelUi): Promise<void> {
  await panel.waitForAttached(true)
  await expect(panel.root.getByTestId(BROWSER_TEST_IDS.STILL)).toHaveCount(0)
}

test.describe('the menu layer over a live page (#530 slice 12, D14)', () => {
  test.skip(process.platform === 'win32', 'the menu layer is built for macOS and Linux; Windows keeps the still-picture path')
  // Exclusive OS-focus lease (e2e/fixtures/osFocusLock.ts): the layer closes its menu when the window blurs, as
  // it should, so another worker's app taking the key window mid-test closed the menu under it (#530: 2 of 5
  // with two workers on one xvfb display, 8 of 8 alone). Every test here also reads or moves native focus.
  test.use({ appEnv: { ERFANA_MENU_LAYER: '1' }, needsOsFocus: true })

  test('a project-tree menu that crosses the page is drawn in the layer; the page stays live and running', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn(), 'the layer is on for this file').toBe(true)
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const tree = new ProjectTreePage(windowWithTestProject)
    const panel = await ui.openFromPage(browserServers.sites.static.url('/popups.html'))
    await loadPage(panel, browserServers.sites.static.url('/animation.html'))
    await expectPageLive(panel)
    const page = await boxOf(panel.placeholder)

    const row = tree.rootFolderRow()
    const rowBox = await boxOf(row)
    await row.click({ button: 'right', position: { x: rowBox.width - 4, y: rowBox.height / 2 } })
    const menu = await layer.waitForMenu()
    expect(menu.items.length).toBeGreaterThan(0)
    // Nothing in the DOM: the layer draws it.
    await expect(tree.contextMenu()).toHaveCount(0)
    // The view's bounds are window DIP; at 100 % zoom (the suite's) they are the page's CSS px.
    const layerBox = (await layer.state()).menu?.bounds ?? { x: 0, y: 0, width: 0, height: 0 }
    expect(layerBox.width, 'the view is sized to the menu, not the window').toBeLessThan(page.width)
    expect(overlaps(layerBox, page), 'the menu is over the page').toBe(true)
    // The first item has focus, in the layer.
    expect(menu.items.find((item) => item.role !== 'separator')?.focused).toBe(true)

    await expectPageLive(panel)
    await expectPageRunning(panel)

    // Escape in the layer closes the menu; the keys go back to the main window, the opener.
    await layer.press('Escape')
    await layer.waitForMenuGone()
    await expect.poll(() => windowWithTestProject.evaluate(() => document.hasFocus()), { timeout: LAYER_WAIT_MS }).toBe(true)
    await expectPageLive(panel)
  })

  test('the Page width and Clear data dropdowns open at once over the live page, and a pointer choice applies', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/animation.html'))
    await expectPageLive(flow.panel)

    await flow.ui.widthButton.click()
    const width = await layer.waitForMenu()
    expect(width.label).toBe('Page width')
    expect(width.items.filter((item) => item.role === 'menuitemradio').length).toBeGreaterThan(1)
    // No still picture was taken for it (QG A6).
    await expectPageLive(flow.panel)
    await expectPageRunning(flow.panel)
    const phone = width.items.find((item) => item.role === 'menuitemradio' && /^Phone/.test(item.text))
    expect(phone, 'a Phone preset is offered').toBeDefined()
    await layer.chooseByPointer(phone?.text ?? '')
    await expect(flow.ui.widthButton).toHaveAccessibleName(/^Page width: Phone/, { timeout: LAYER_WAIT_MS })

    const clear = flow.panel.rowButton('Clear data')
    if (await clear.isVisible()) {
      await clear.click()
      const menu = await layer.waitForMenu(2)
      expect(menu.items.map((item) => item.text)).toEqual(['Clear browsing data', "Forget this project's browser data"])
      await expectPageLive(flow.panel)
      await layer.press('Escape')
      await layer.waitForMenuGone()
      await expect(clear).toBeFocused({ timeout: LAYER_WAIT_MS })
    }
  })

  test('pressing the open Page width dropdown\'s button closes it, and the press does not reopen it (QG-8 #3)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/animation.html'))
    await expectPageLive(flow.panel)

    await flow.ui.widthButton.click()
    await layer.waitForMenu()
    await expect(flow.ui.widthButton).toHaveAttribute('aria-expanded', 'true')

    // The press takes focus from the layer (which closes the menu) and is the button's click: one close, no reopen.
    await flow.ui.widthButton.click()
    await layer.waitForMenuGone()
    await expect(flow.ui.widthButton).toHaveAttribute('aria-expanded', 'false')
    // The keys are in the window, on the button – a reopened menu would have taken them into the layer.
    await expect(flow.ui.widthButton).toBeFocused({ timeout: LAYER_WAIT_MS })
    expect((await layer.state()).menuOpen, 'the click did not reopen the menu').toBe(false)
    await expect(flow.ui.widthButton).toHaveAttribute('aria-expanded', 'false')

    // It still opens: ↓ on the focused button (a click this soon would fall in the opener's grace window).
    await windowWithTestProject.keyboard.press('ArrowDown')
    await layer.waitForMenu()
    await layer.press('Escape')
    await layer.waitForMenuGone()
  })

  test('pressing the open "…" button of a narrow second row closes its menu, and the press does not reopen it (QG-8 #3)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/animation.html'))
    // The design's #browser-narrow tab: row 2 moves actions into "…".
    await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).setPanelWidth(flow.panel, NARROW_TAB_PX)
    const more = flow.panel.overflowButton
    await expect(more).toBeVisible()
    await expectPageLive(flow.panel)

    await more.click()
    await layer.waitForMenu()
    await expect(more).toHaveAttribute('aria-expanded', 'true')

    // The press takes focus from the layer (which closes the menu) and is the button's click: one close, no reopen.
    await more.click()
    await layer.waitForMenuGone()
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(more).toBeFocused({ timeout: LAYER_WAIT_MS })
    expect((await layer.state()).menuOpen, 'the click did not reopen the menu').toBe(false)
    await expect(more).toHaveAttribute('aria-expanded', 'false')

    // It still opens: ↓ on the focused button (a click this soon would fall in the opener's grace window).
    await windowWithTestProject.keyboard.press('ArrowDown')
    await layer.waitForMenu()
    await layer.press('Escape')
    await layer.waitForMenuGone()
  })

  test('the page right-click menu opens over the live page and Escape gives the page its keys back', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/animation.html'))
    const box = await flow.rect('#target-button')
    const at = await flow.aim(box)
    await flow.click(at.x, at.y, 'right')
    const menu = await layer.waitForMenu()
    expect(menu.label).toBe('Page actions')
    expect(menu.items.some((item) => item.text === 'Reload')).toBe(true)
    await expectPageLive(flow.panel)
    await expectPageRunning(flow.panel)
    await layer.press('Escape')
    await layer.waitForMenuGone()
    await expectPageLive(flow.panel)
  })

  test('Select mode: the label is over the page, the page keeps its height, and the Select menu opens over the paused page', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/events.html'))
    const before = await boxOf(flow.panel.placeholder)
    const tabId = await flow.tabId()

    await flow.waitForPageFocus()
    await flow.pickKey()
    await flow.waitForActive(true)
    // Over the page: the label window shows the words; the DOM row is a hidden measure of no height.
    const label = await layer.waitForLabel(tabId, /^Select mode/)
    expect(label?.bounds?.width ?? 0).toBeGreaterThan(0)
    await expect(flow.panel.root.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL_ROW)).toHaveAttribute('data-over-page', 'true')
    expect((await boxOf(flow.panel.placeholder)).y, 'the page did not move down for a label row').toBe(before.y)

    // Pick an element: the Select menu is drawn in the layer above the paused page – no still picture.
    await flow.hover('#link', 'a#link ')
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
    const menu = await layer.waitForMenu()
    expect(menu.items.some((item) => item.role === 'menuitem')).toBe(true)
    await flow.waitForFrozen(true)
    await expect(flow.panel.root.getByTestId(BROWSER_TEST_IDS.STILL)).toHaveCount(0)
    await layer.waitForLabel(tabId, selectLabel({ place: 'menu', held: true }))

    await layer.press('Escape')
    await layer.waitForMenuGone()
    await flow.waitForFrozen(false)
  })

  test('the Select label goes while a menu lies over its place, and comes back when the menu closes', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    const tabId = await flow.tabId()
    await flow.waitForPageFocus()
    await flow.pickKey()
    await flow.waitForActive(true)
    await layer.waitForLabel(tabId, /^Select mode/)

    await flow.ui.widthButton.click()
    const widths = await flow.panel.openMenu('Page width')
    flow.ui.follow(widths)
    await expect(widths).toBeVisible()
    await layer.waitForLabel(tabId, null)

    await flow.ui.pressInMenu('Escape')
    await expect(widths).toHaveCount(0)
    await layer.waitForLabel(tabId, /^Select mode/)
  })

  test('Explain refused on a bare shell: the Select menu in the layer gets the keys back, and Escape closes it (QG-8 #1)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    // A bare shell in front of the target terminal: Explain is refused with the "Prompt not sent" toast.
    await send.startShell()
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, send.panel)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()

    await flow.waitForPageFocus()
    await flow.pickKey()
    await flow.waitForActive(true)
    await flow.hover('#save-label', 'span#save-label ')
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
    const menu = await layer.waitForMenu()
    expect(menu.items.find((item) => item.focused)?.text, 'Explain has the keys when the menu opens').toBe('Explain')

    // Explain: main gives the window the keys while the send runs, and the send is refused.
    await layer.press('Return')
    await expect
      .poll(async () => (await send.toastsBesidesProfileOffer()).filter((t) => t.type === 'error').map((t) => t.text).join('\n'), { timeout: LAYER_WAIT_MS })
      .toContain('shows a shell with nothing running')

    // The menu stays open with its items enabled again – and the layer has the keys back, on Explain.
    await expect
      .poll(async () => {
        const now = await layer.menu()
        return now?.items.find((item) => item.focused && !item.disabled)?.text ?? null
      }, { timeout: LAYER_WAIT_MS, message: 'the layer menu has the keys again, on Explain' })
      .toBe('Explain')
    // Main's own focus read: the window's document.hasFocus() is always true in this lane (Playwright emulates focus
    // for the page it drives – browser-pick-freeze.e2e.ts, the control test), so it cannot show the layer has the keys.
    await expect
      .poll(async () => (await layer.state()).menuFocused, { timeout: LAYER_WAIT_MS, message: 'the layer menu has OS keyboard focus' })
      .toBe(true)

    await layer.press('Escape')
    await layer.waitForMenuGone()
    await flow.waitForFrozen(false)
    expect(await send.captureFiles()).toEqual([])
  })

  test('a toast that crosses the page is drawn in the toast layer and never focused; the page stays live', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const layer = new MenuLayerPage(appWithTestProject)
    expect(await layer.isOn()).toBe(true)
    const flow = new PickFlow(appWithTestProject, windowWithTestProject, await new BrowserTabUiPage(appWithTestProject, windowWithTestProject).openFromPage(browserServers.sites.static.url('/popups.html')))
    await flow.load(browserServers.sites.static.url('/animation.html'))
    // The first Select-mode turn-on in a project offers the deny rule as a toast (plan D24).
    await flow.waitForPageFocus()
    await flow.pickKey()
    await flow.waitForActive(true)
    const container = windowWithTestProject.getByTestId(TEST_IDS.TOAST_CONTAINER)
    await expect(container.locator('.toast')).not.toHaveCount(0, { timeout: LAYER_WAIT_MS })
    // The stack sits bottom left, which in the default layout is over the tree: lay it over the page to cross it.
    const page = await boxOf(flow.panel.placeholder)
    await container.evaluate((el, left) => {
      ;(el as HTMLElement).style.left = `${left}px`
      window.dispatchEvent(new Event('resize'))
    }, Math.round(page.x + 16))
    await expect(container).toHaveAttribute('data-route', 'layer', { timeout: LAYER_WAIT_MS })
    await layer.waitForToasts(true)
    expect((await layer.toasts()).length).toBeGreaterThan(0)
    await expectPageLive(flow.panel)
    await expectPageRunning(flow.panel)
    // The toast view never takes focus: the page keeps the keys.
    expect(await flow.isPageFocused()).toBe(true)

    // Closing the toast in the window takes the layer copy away too.
    await container.getByTestId(TEST_IDS.TOAST_BTN_DISMISS).first().click()
    await expect(container.locator('.toast')).toHaveCount(0, { timeout: LAYER_WAIT_MS })
    await layer.waitForToasts(false)
  })
})
