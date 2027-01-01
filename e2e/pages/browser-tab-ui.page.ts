// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The built-in browser's renderer UI (commits 17–18): the New
 * browser tab tool, the browser editor tabs, the navigation row, the address
 * bar, the second toolbar row (every page action, its "…" menu when narrow and
 * the zoom trio, #530), the strip rows, the find row, the page menu, the
 * Erfana pages and the page area – driven the way a user drives them, through
 * Erfana's DOM. Controls are found by role and accessible name; the panel,
 * the page placeholder and the editor tab by `BROWSER_TEST_IDS`.
 *
 * Main-side facts (which tabs exist, whether a page is attached) come from the
 * test hooks through {@link BrowserTabPage}; the page's own content through
 * {@link BrowserPagePage}. Condition-based waits only.
 *
 * ```ts
 * const ui = new BrowserTabUiPage(app, window)
 * const tab = await ui.openWithButton()
 * await tab.load('localhost:5173')
 * ```
 */
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { BROWSER_TEST_IDS } from '../../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { BrowserTabPage } from './browser-tab.page'
import { BrowserPagePage, testHook, type HookTab } from './browser-page.page'
import { layerMenuPage, MenuLayerPage, waitOutDomMenuGuard } from './menu-layer.page'

const UI_WAIT_MS = 15_000

/** One browser panel in the editor area. */
export class BrowserPanelUi {
  constructor(
    readonly window: Page,
    readonly root: Locator,
    private readonly tabs: BrowserTabPage
  ) {}

  /** Main's tab id, once the panel hosts one. */
  async tabId(): Promise<string> {
    await expect(this.root).toHaveAttribute('data-browser-tab-id', /^browser-tab-\d+$/, {
      timeout: UI_WAIT_MS
    })
    return (await this.root.getAttribute('data-browser-tab-id'))!
  }

  get addressBar(): Locator {
    return this.root.getByRole('combobox', { name: 'Address and search' })
  }

  get navigation(): Locator {
    return this.root.getByRole('group', { name: 'Navigation' })
  }

  /** The address bar's resting display (drawn over the input while it is not edited). */
  get addressDisplay(): Locator {
    return this.root.locator('.erf-brw-address__display')
  }

  /** The registrable domain in the resting display. */
  get addressDomain(): Locator {
    return this.addressDisplay.locator('.erf-brw-address__domain')
  }

  /** The parts of the resting display, in DOM order (scheme, subdomain, domain, port, path). */
  get addressParts(): Locator {
    return this.addressDisplay.locator(':scope > span')
  }

  button(name: string): Locator {
    return this.navigation.getByRole('button', { name, exact: true })
  }

  get placeholder(): Locator {
    return this.root.getByTestId(BROWSER_TEST_IDS.PAGE_PLACEHOLDER)
  }

  get refused(): Locator {
    return this.root.getByTestId(BROWSER_TEST_IDS.REFUSED)
  }

  get emptyHint(): Locator {
    return this.root.getByText(/Load your app, then click/)
  }

  /** The strip above the page (commit 18). */
  get strip(): Locator {
    return this.root.getByTestId(BROWSER_TEST_IDS.STRIP)
  }

  /** The strip row of `kind` (`popupBlocked`, `leavePage`, …). */
  stripRow(kind: string): Locator {
    return this.strip.locator(`[data-strip-kind="${kind}"]`)
  }

  /**
   * Press a strip row's button once its input guard is over (OD-6): the
   * button drops `aria-disabled` when the renderer's guard ends, and main's
   * own guard runs on the same real time (its test clock only adds offsets).
   */
  async answerRow(kind: string, name: string): Promise<void> {
    const button = this.stripRow(kind).getByRole('button', { name, exact: true })
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: UI_WAIT_MS })
    await button.click()
  }

  /**
   * Dismiss the strip rows the host machine adds by itself – "No keyring" on
   * a Linux host without a keyring – so a test that walks the F6 zones starts
   * from an empty strip, as on a host with a keyring. For a project's first
   * tab, after a load: the notice shows there once per project and run.
   *
   * The row's going moves the page up under the pointer, which starts main's
   * click guard: a click or Enter in the page within it is
   * ignored as aimed at the old layout. Main records the move as it places
   * the page, so once the page has its new size the guard is known; main's
   * test clock is then moved past it instead of waiting it out.
   */
  async dismissHostRows(): Promise<void> {
    const keyring = this.stripRow('keyring')
    // Main shows the notice when Linux stores secrets in the weak `basic_text` store (no keyring).
    const noKeyring = await this.tabs.app.evaluate(
      ({ safeStorage }) => process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'
    )
    if (!noKeyring) {
      await expect(keyring).toHaveCount(0)
      return
    }
    await expect(keyring).toBeVisible({ timeout: UI_WAIT_MS })
    const page = await this.page()
    const before = await page.eval<number>('innerHeight')
    await this.answerRow('keyring', 'Dismiss')
    await expect(keyring).toHaveCount(0, { timeout: UI_WAIT_MS })
    await page.waitFor(`innerHeight !== ${before}`, 'the page grew into the dismissed row')
    const tabId = await this.tabId()
    const { clickGuardUntil } = await testHook<{ clickGuardUntil: number }>(this.tabs.app, 'browserInput', 'routingState', tabId)
    const now = await testHook<number>(this.tabs.app, 'clock', 'now')
    if (clickGuardUntil >= now) await testHook(this.tabs.app, 'clock', 'advance', clickGuardUntil - now + 1)
  }

  /**
   * The toolbar's second row (#530 slice 10): Select mode, Find, Page width ▾, Open last capture, DevTools, Open in
   * system browser, Clear data ▾ and the zoom trio pinned at its end. There is no status bar and no More.
   */
  get rowTwo(): Locator {
    return this.root.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
  }

  /** A button on the second row, by its exact accessible name. */
  rowButton(name: string): Locator {
    return this.rowTwo.getByRole('button', { name, exact: true })
  }

  /** The second row's "…" button: shown only when the row is too narrow for every action (Toolbar overflow card). */
  get overflowButton(): Locator {
    return this.rowTwo.getByRole('button', { name: 'More actions', exact: true })
  }

  /** The zoom percent on the second row: shows the zoom and resets it to 100% (#530; disabled at 100%). */
  get zoomPercent(): Locator {
    return this.rowTwo.getByRole('button', { name: /% zoom, reset to 100%$/ })
  }

  /** The page is a `<webview>` in the window's own document (the own engine's page host), not a native view. */
  async pageInDom(): Promise<boolean> {
    const { webContentsId } = await this.hookTab()
    return this.tabs.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.getType() === 'webview', webContentsId)
  }

  /** The address suggestions: in the panel, or – above a `<webview>` page – in the window's portal (`OverPage.tsx`). */
  get suggestions(): Locator {
    const list = { name: 'Suggestions' }
    return this.root.getByRole('listbox', list).or(this.window.locator('[data-over-page="true"]').getByRole('listbox', list).visible())
  }

  /** The find bar: in the panel, or – above a `<webview>` page – in the window's portal (`OverPage.tsx`). */
  get findRow(): Locator {
    const bar = { name: 'Find in page', exact: true }
    return this.root.getByTestId(BROWSER_TEST_IDS.FIND_ROW).getByRole('search', bar).or(this.window.locator('[data-over-page="true"]').getByRole('search', bar).visible())
  }

  get findField(): Locator {
    return this.findRow.getByRole('searchbox', { name: 'Find in page' })
  }

  /** The find count as drawn ("2 of 3"). */
  get findCount(): Locator {
    return this.findRow.locator('.search-match-count')
  }

  /** A toolbar control anywhere in the tab's toolbar, by its exact name (row 1 or row 2). */
  tool(name: string): Locator {
    return this.root.getByRole('button', { name, exact: true })
  }

  /** The Erfana page's heading (load error, certificate, crashed). */
  get pageHeading(): Locator {
    return this.root.getByRole('heading', { level: 2 })
  }

  /**
   * A menu drawn by Erfana, by its accessible name: outside the panel – in the window's menu layer where it runs
   * (#530 D14: the tab's menus and toolbar dropdowns open over its live page, so the layer draws them), else the
   * window's portal root.
   */
  menu(name: string | RegExp): Locator {
    return this.menuIn(layerMenuPage(this.tabs.app) ?? this.window, name)
  }

  private menuIn(page: Page, name: string | RegExp): Locator {
    return page.getByRole('menu', typeof name === 'string' ? { name, exact: true } : { name })
  }

  /**
   * Wait until the menu `name` is shown and answer it where it is drawn. Where the menu layer runs, a menu goes there
   * only when it crosses the live page; one that fits above it (a strip row can push the page down) is drawn in the
   * window's DOM (`ContextMenu.tsx`, the `dom` route) – so both are looked in.
   *
   * @param name - The menu's accessible name
   * @returns The shown menu, on the page that draws it
   */
  async openMenu(name: string | RegExp): Promise<Locator> {
    const layer = layerMenuPage(this.tabs.app)
    const pages = layer === null ? [this.window] : [layer, this.window]
    let found: Locator | null = null
    await expect
      .poll(
        async () => {
          for (const page of pages) {
            const menu = this.menuIn(page, name)
            if (await menu.isVisible()) {
              found = menu
              return true
            }
          }
          return false
        },
        { timeout: UI_WAIT_MS, message: `the menu ${String(name)} is shown` }
      )
      .toBe(true)
    return found!
  }

  /**
   * The box of an open {@link menu} in the app window's CSS px, or `null` while none is drawn: in the menu layer the
   * box inside the layer page offset by the layer view's place in the window (#530 D14), else the box in the window.
   *
   * @param menu - A {@link menu} locator
   */
  async menuBoxInWindow(menu: Locator): Promise<{ x: number; y: number; width: number; height: number } | null> {
    const inPage = await menu.boundingBox()
    if (inPage === null || menu.page() !== layerMenuPage(this.tabs.app)) return inPage
    return new MenuLayerPage(this.tabs.app).inWindow(inPage)
  }

  /**
   * Wait until a press on an open {@link menu} counts: in the menu layer, until its pointer guard ended (QG SEC-6 –
   * a press inside it is dropped); the DOM menu's own over a `<webview>` page.
   *
   * @param item - An item of the menu
   */
  async waitOutMenuGuard(item: Locator): Promise<void> {
    if (layerMenuPage(this.tabs.app) !== null) await new MenuLayerPage(this.tabs.app).waitOutPointerGuard()
    else await waitOutDomMenuGuard(item)
  }

  /**
   * Choose `item` of an open {@link menu} by pointer, as a user does. In the menu layer the layer's pointer guard
   * is passed first and the press is checked to have counted (`MenuLayerPage.chooseItem`); else a plain click.
   *
   * @param item - The item, located inside {@link menu}
   */
  async chooseMenuItem(item: Locator): Promise<void> {
    // Decided by where the item is drawn: a menu that does not cross the page stays in the window's DOM.
    if (item.page() !== layerMenuPage(this.tabs.app)) {
      await waitOutDomMenuGuard(item)
      await item.click()
    } else await new MenuLayerPage(this.tabs.app).chooseItem(item, item.toString())
  }

  /**
   * Run the second row's action `name` the way a user can at the current width: its button when it is on the row,
   * otherwise the same item in the row's "…" menu (Toolbar overflow card).
   */
  async runAction(name: string): Promise<void> {
    const button = this.rowButton(name)
    if (await button.isVisible()) {
      await button.click()
      return
    }
    await this.overflowButton.click()
    await this.chooseMenuItem(this.menu('Page tools').getByRole('menuitem', { name, exact: true }))
  }

  /** Open the **Clear data** dropdown (or the "…" menu, when the row is narrow) and choose `item`. */
  async chooseClearData(item: string): Promise<void> {
    const button = this.rowButton('Clear data')
    if (await button.isVisible()) {
      await button.click()
      await this.chooseMenuItem((await this.openMenu('Clear data')).getByRole('menuitem', { name: item, exact: true }))
      return
    }
    await this.overflowButton.click()
    await this.chooseMenuItem((await this.openMenu('Page tools')).getByRole('menuitem', { name: item, exact: true }))
  }

  /**
   * Type `text` into the address bar and press Enter; resolves once the address bar has had the key.
   *
   * Main sends the key, not Playwright's `press`: Enter gives the keyboard focus to the page within milliseconds, the
   * rest of Playwright's key press then lands on a page that is just being replaced, and its answer never comes.
   */
  async load(text: string): Promise<void> {
    await this.addressBar.click()
    await this.addressBar.fill(text)
    const heard = await this.addressBar.evaluateHandle((input) => ({ key: new Promise<void>((resolve) => input.addEventListener('keydown', () => resolve(), { once: true })) }))
    await testHook(this.tabs.app, 'browserInput', 'windowKey', await this.tabId(), 'Enter')
    await heard.evaluate(({ key }) => key)
  }

  /** Wait until main reports `expected` for this panel's tab. */
  async waitForState(expected: Parameters<BrowserTabPage['waitForState']>[1]): Promise<void> {
    await this.tabs.waitForState(await this.tabId(), expected)
  }

  /** The page inside this tab, for reads through the main-side hooks. */
  async page(): Promise<BrowserPagePage> {
    return this.tabs.page(await this.tabId())
  }

  /** Main's view of this tab (test hook). */
  async hookTab(): Promise<HookTab> {
    const tabId = await this.tabId()
    const found = (await this.tabs.tabs()).find(tab => tab.tabId === tabId)
    if (found === undefined) throw new Error(`Main holds no ${tabId}`)
    return found
  }

  /** Wait until main has (or has not) the page view attached to the window. */
  async waitForAttached(attached: boolean): Promise<void> {
    await expect
      .poll(async () => (await this.hookTab()).attached, { timeout: UI_WAIT_MS })
      .toBe(attached)
  }
}

export class BrowserTabUiPage {
  readonly tabs: BrowserTabPage

  constructor(
    readonly app: ElectronApplication,
    readonly window: Page
  ) {
    this.tabs = new BrowserTabPage(app, window)
  }

  /** The New browser tab tool in the editor strip. */
  get newTabButton(): Locator {
    return this.window.getByRole('button', { name: 'New browser tab', exact: true })
  }

  /** Every browser panel, in DOM order. */
  get panels(): Locator {
    return this.window.getByTestId(BROWSER_TEST_IDS.PANEL)
  }

  /** Every browser editor tab, in tab-strip order. */
  get editorTabs(): Locator {
    return this.window.getByTestId(BROWSER_TEST_IDS.EDITOR_TAB)
  }

  /** The panel that is drawn now (dockview keeps hidden ones mounted). */
  visiblePanel(): BrowserPanelUi {
    return new BrowserPanelUi(this.window, this.panels.locator('visible=true'), this.tabs)
  }

  /** Click New browser tab and wait for the new panel to host a tab. */
  async openWithButton(): Promise<BrowserPanelUi> {
    await this.tabs.installRecorder()
    const before = await this.panels.count()
    await this.newTabButton.click()
    await expect(this.panels).toHaveCount(before + 1, { timeout: UI_WAIT_MS })
    const panel = this.visiblePanel()
    await panel.tabId()
    return panel
  }

  /**
   * The tab a page opens itself: load `openerUrl` (`popups.html`) in a new tab and click its `_blank` link. Such a tab
   * adopts Chromium's own page, so it is the one native page view among a window's `<webview>` tabs.
   */
  async openFromPage(openerUrl: string): Promise<BrowserPanelUi> {
    const opener = await this.openWithButton()
    const openerTab = await opener.tabId()
    await opener.load(openerUrl)
    await opener.waitForState({ committedUrl: openerUrl, loading: false })
    const page = await opener.page()
    await page.waitForLoaded(openerUrl)
    // Linux without a keyring says so once per project, in its first tab: this one, not the tab it opens.
    await opener.dismissHostRows()
    const before = await this.panels.count()
    await page.clickSelector('#blank-link')
    await expect(this.panels).toHaveCount(before + 1, { timeout: UI_WAIT_MS })
    const panel = this.visiblePanel()
    await expect.poll(() => panel.tabId(), { timeout: UI_WAIT_MS }).not.toBe(openerTab)
    expect(await panel.pageInDom(), 'a page-opened tab is a native view').toBe(false)
    return panel
  }

  /** Run File › New browser tab from the application menu, as a mouse user would. */
  async openFromAppMenu(): Promise<BrowserPanelUi> {
    await this.tabs.installRecorder()
    const before = await this.panels.count()
    await this.app.evaluate(async ({ Menu, BrowserWindow }) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      const file = Menu.getApplicationMenu()?.items.find(item => item.label === 'File')
      const item = file?.submenu?.items.find(entry => entry.label === 'New browser tab')
      if (item === undefined) throw new Error('File › New browser tab is missing')
      const win = BrowserWindow.getAllWindows().find(w => w.isFocused()) ?? BrowserWindow.getAllWindows()[0]
      // A menu click, not the accelerator.
      item.click({ triggeredByAccelerator: false } as unknown as KeyboardEvent, win, win?.webContents)
    })
    await expect(this.panels).toHaveCount(before + 1, { timeout: UI_WAIT_MS })
    const panel = this.visiblePanel()
    await panel.tabId()
    return panel
  }

  /**
   * Resize Erfana's window until `panel` is `width` CSS px wide. When the
   * editor area stops shrinking at the other panels' minimum sizes, the panel
   * itself is held to `width`.
   */
  async setPanelWidth(panel: BrowserPanelUi, width: number): Promise<void> {
    const panelWidth = async (): Promise<number> => (await panel.root.boundingBox())?.width ?? 0
    const delta = Math.round((await panelWidth()) - width)
    if (delta !== 0) {
      await this.app.evaluate(async ({ BrowserWindow }, d) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.isVisible())
        if (win === undefined) throw new Error('No visible window')
        win.setMinimumSize(200, 200)
        const [w, h] = win.getContentSize()
        win.setContentSize(w - d, h)
      }, delta)
      // Until the layout settles: two reads in a row agree.
      let last = -1
      await expect
        .poll(
          async () => {
            const now = await panelWidth()
            const settled = now === last
            last = now
            return settled
          },
          { timeout: UI_WAIT_MS, intervals: [100, 200, 300] }
        )
        .toBe(true)
    }
    // The same tolerance as the check below: a 1-px step (700 → 701) the window resize did not make is forced too.
    if (Math.abs((await panelWidth()) - width) >= 0.5) {
      await panel.root.evaluate((el, w) => {
        const root = el as HTMLElement
        root.style.width = `${w}px`
        root.style.flex = '0 0 auto'
      }, width)
    }
    await expect.poll(panelWidth, { timeout: UI_WAIT_MS }).toBeCloseTo(width, 0)
  }

  /** The newest popup window's host page (its origin strip), once one is open. */
  async popupHost(count = 1): Promise<Page> {
    const hosts = (): Page[] => this.app.windows().filter(w => w.url().includes('#browser-popup'))
    await expect.poll(() => hosts().length, { timeout: UI_WAIT_MS }).toBeGreaterThanOrEqual(count)
    return hosts()[count - 1]!
  }

  /** The read-only address field of a popup's origin strip. */
  popupAddress(host: Page): Locator {
    return host.getByRole('textbox', { name: 'Pop-up window address' })
  }

  /** The browser editor tab whose panel hosts `tabId`. */
  editorTabFor(index: number): Locator {
    return this.editorTabs.nth(index)
  }

  /** Close every browser editor tab, through their close buttons. */
  async closeAll(): Promise<void> {
    while ((await this.editorTabs.count()) > 0) {
      const count = await this.editorTabs.count()
      const tab = this.editorTabs.first()
      await tab.hover()
      await tab.getByRole('button', { name: /^Close / }).click()
      await expect(this.editorTabs).toHaveCount(count - 1, { timeout: UI_WAIT_MS })
    }
  }
}
