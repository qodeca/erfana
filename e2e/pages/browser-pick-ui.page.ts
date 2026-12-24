// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The built-in browser's Select mode and send UI (spec 025; #509): the pick
 * row, the Select menu (the shared context menu, drawn in the portal root)
 * and the prompt dialog over the page's still image – driven the way a user
 * drives them, through Erfana's DOM, by role and accessible name. There is
 * no target chooser: the prompt goes to the most recently focused terminal.
 *
 * The page's own pointer and keys go through {@link PickDriver} (main-side
 * input hooks): the native page is not part of Erfana's DOM. Condition-based
 * waits only.
 *
 * ```ts
 * const pick = new BrowserPickUi(panel, app)
 * await pick.pickButton.click()
 * await pick.confirm('#save-label', 'span#save-label ')
 * ```
 */
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { BROWSER_TEST_IDS } from '../../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { CONTEXT_BOX_TEST_ID } from '../../src/renderer/src/components/Dialog/dialogTestIds'
import type { BrowserPanelUi } from './browser-tab-ui.page'
import { mainHook, PickDriver, PICK_WAIT_MS, settleSelectMode, type Box } from './browser-pick.page'
import { layerMenuPage, MenuLayerPage, waitOutDomMenuGuard } from './menu-layer.page'
import { browserHook, testHook } from './browser-page.page'
import { PickBubble, type PageView, type ViewPoint } from './browser-pick-bubble.page'

export type { ViewPoint } from './browser-pick-bubble.page'

export class BrowserPickUi {
  /** The "…" bubble (owner decisions 2026-12-16): looked for in the page's painted pixels, or on Erfana's outline surface. */
  private readonly bubble: PickBubble

  constructor(
    readonly panel: BrowserPanelUi,
    private readonly app: ElectronApplication
  ) {
    this.bubble = new PickBubble(panel, app)
  }

  get row(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
  }

  get pickButton(): Locator {
    return this.row.getByRole('button', { name: 'Select mode', exact: true })
  }

  /** The toolbar's last control: Zoom in, pinned at the second row's end (#530 slice 10). */
  get lastControl(): Locator {
    return this.row.getByRole('button', { name: 'Zoom in', exact: true })
  }

  /** The second row's Page width dropdown (#530: an icon and a caret; its name says the preset). */
  get widthButton(): Locator {
    return this.row.getByRole('button', { name: /^Page width: / })
  }

  /**
   * Select mode's violet label above the page (#530 "The violet label"): the mode, the outlined element or a note,
   * and the key that gets out, in one line – only while Select mode is on, and none while a dialog is open.
   */
  get label(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL)
  }

  /**
   * Assert the tab shows no visible status words `text`: there is one status place, the violet {@link label}, and
   * the toolbar carries no words (#530 – the status bar is gone).
   */
  async expectNoStatusText(text: string | RegExp): Promise<void> {
    // filter + count, not `not.toContainText`: the label is absent while Select mode is off, and a negated text
    // assertion on a missing element fails rather than passes.
    await expect(this.label.filter({ hasText: text })).toHaveCount(0)
    await expect(this.toolbar.filter({ hasText: text })).toHaveCount(0)
  }

  /** The toolbar: the navigation row and the second row, one `role="toolbar"` and one Tab stop (#508, #530). */
  get toolbar(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.TOOLBAR)
  }

  get still(): Locator {
    return this.panel.root.getByTestId(BROWSER_TEST_IDS.STILL)
  }

  /**
   * Where the Select menu is drawn: the menu layer's page, over the live page, where the layer runs (#530 D14 –
   * macOS and Linux; the suite with `ERFANA_E2E_MENU_LAYER=1`), else the window's portal root.
   */
  private get menuPage(): Page {
    return this.drawnIn ?? layerMenuPage(this.app) ?? this.panel.window
  }

  /**
   * The window, when the last {@link waitForMenu} found the Select menu in its DOM although the layer runs: a menu
   * whose place does not cross the live page is drawn there by design (`ContextMenu.tsx`, the `dom` route).
   */
  private drawnIn: Page | null = null

  /**
   * Wait until the Select menu is shown, wherever it is drawn – the menu layer or the window's DOM – and read it
   * there from now on, until the next call.
   */
  async waitForMenu(timeout: number = PICK_WAIT_MS): Promise<void> {
    const layer = layerMenuPage(this.app)
    if (layer === null) {
      this.drawnIn = null
      await expect(this.actions).toBeVisible({ timeout })
      return
    }
    let found: Page | null = null
    await expect
      .poll(
        async () => {
          for (const page of [layer, this.panel.window]) {
            if (await page.getByTestId(BROWSER_TEST_IDS.SELECT_MENU).isVisible()) {
              found = page
              return true
            }
          }
          return false
        },
        { timeout, message: 'the Select menu is shown' }
      )
      .toBe(true)
    this.drawnIn = found === this.panel.window ? found : null
  }

  /** The Select menu: the shared context menu, in the menu layer or the window's portal root (not inside the panel). */
  get actions(): Locator {
    return this.menuPage.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)
  }

  /**
   * The prompt dialog: the shared modal prompt dialog every tab uses (#530
   * slice 6), drawn in the window's portal root, not inside the panel.
   */
  get dialog(): Locator {
    return this.panel.window.getByTestId(TEST_IDS.DIALOG_PROMPT)
  }

  /** The dialog's context box: the element's picture, name, size and page, and where Send goes. */
  get dialogContext(): Locator {
    return this.dialog.getByTestId(CONTEXT_BOX_TEST_ID)
  }

  /**
   * The error under the dialog's field (#dialog-error, #dialog-send-error): a blank submit's, tied to the field by
   * `aria-describedby` and read as focus returns to it, or a send's refusal, which is also an alert.
   */
  get dialogFieldError(): Locator {
    return this.dialog.locator('.erf-field__error')
  }

  /** The dialog's inline send error under the field (#dialog-send-error): a refusal, never a toast. */
  get dialogSendError(): Locator {
    return this.dialog.locator('.erf-field__error[role="alert"]')
  }

  /**
   * An item of the Select menu, by its visible label ("Explain", "Ask"). The
   * menu has no header (#530): the element's label is its accessible name,
   * "{name}, {w} by {h}" – assert it with `toHaveAccessibleName` on {@link actions}.
   */
  action(name: string): Locator {
    return this.actions.getByRole('menuitem', { name, exact: true })
  }

  /**
   * Choose the Select menu's item `name` by pointer, as a user clicks it. In the menu layer the press waits out the
   * layer's pointer guard on main's test clock first – a press inside it is dropped by design (QG SEC-6).
   */
  async chooseAction(name: string): Promise<void> {
    const item = this.action(name)
    if (!this.menuInLayer) {
      await waitOutDomMenuGuard(item)
      await item.click()
      return
    }
    await new MenuLayerPage(this.app).chooseItem(item, name)
  }

  /**
   * Before typing key by key into a dialog an item opened from the menu layer: main sees the app window focused
   * (the layer handed it the keys, QG A9), and the window has drawn two frames since, so that focus change reached
   * its page – a late one would put the caret back mid-typing. A no-op wait without the layer.
   */
  async waitForKeysInWindow(): Promise<void> {
    if (!this.menuInLayer) return
    await new MenuLayerPage(this.app).waitForWindowKeys(this.panel.window)
  }

  /**
   * Choose the item `name` with a double click, as a user double-clicks it. In the menu layer the layer's pointer
   * guard is passed first (as in {@link chooseAction}), so both presses are the user's – the second one is what
   * the test is about.
   */
  async doubleChooseAction(name: string): Promise<void> {
    const item = this.action(name)
    if (this.menuInLayer) {
      await expect(item).toBeVisible({ timeout: PICK_WAIT_MS })
      await new MenuLayerPage(this.app).passPointerGuard()
    } else await waitOutDomMenuGuard(item)
    await item.dblclick()
  }

  /** Whether the Select menu is drawn in the menu layer in this run (macOS and Linux; else the window's portal root). */
  /**
   * Read the menu helpers ({@link menuInLayer}, {@link pressInMenu}, {@link expectPageAreaUnderMenu}) against `menu` –
   * another menu over the page, such as a toolbar dropdown – where it is drawn, until the next {@link waitForMenu}.
   */
  follow(menu: Locator): void {
    this.drawnIn = menu.page()
  }

  get menuInLayer(): boolean {
    return this.menuPage !== this.panel.window
  }

  /** The open Select menu by its accessible name (`role="menu"`), where it is drawn. */
  menuNamed(name: string): Locator {
    return this.menuPage.getByRole('menu', { name, exact: true })
  }

  /**
   * The Select menu's box in the app window's CSS px now, or `null` while none is drawn: in the menu layer the box
   * inside the layer page offset by the layer view's place in the window, else the box in the window.
   */
  async menuBoxInWindow(): Promise<{ x: number; y: number; width: number; height: number } | null> {
    const inPage = await this.actions.boundingBox()
    if (inPage === null) return null
    return this.menuInLayer ? new MenuLayerPage(this.app).inWindow(inPage) : inPage
  }

  /**
   * The open Select menu's box in the app window's CSS px, once placed: it takes its place (kept inside the window)
   * after it first draws, so the box is read until two reads agree. In the layer the box inside the layer page is
   * offset by the layer view's place in the window.
   */
  async placedMenuInWindow(): Promise<{ x: number; y: number; width: number; height: number }> {
    type Box = { x: number; y: number; width: number; height: number }
    const read = (): Promise<Box | null> => this.menuBoxInWindow()
    let box: Box | null = null
    await expect
      .poll(
        async () => {
          const now = await read()
          const settled = now !== null && box !== null && now.x === box.x && now.y === box.y && now.width === box.width && now.height === box.height
          box = now
          return settled
        },
        { timeout: PICK_WAIT_MS, message: 'the menu is placed' }
      )
      .toBe(true)
    return box!
  }

  /**
   * Assert what shows in the page area while the Select menu is open over a frozen page. In the menu layer the page
   * itself stays on screen (#530 D14, ADR 0011 amended 2026-12-14): no still picture. Without the layer the page is
   * swapped for its still picture (ADR 0011 decision 3). Where the layer runs, a menu drawn in the window's DOM is
   * one that does not cross the page (`ContextMenu.tsx`, the `dom` route), so nothing covers the page then either.
   * A `<webview>` page is DOM under the menu's DOM (engine plan A7): never a still picture.
   */
  async expectPageAreaUnderMenu(): Promise<void> {
    if (await this.pageStaysOnScreen()) {
      await expect(this.panel.placeholder).toBeVisible()
      await expect(this.still).toBeHidden()
    } else await expect(this.still).toBeVisible()
  }

  /** Whether the page itself, not its still picture, is what shows under an open menu (see {@link expectPageAreaUnderMenu}). */
  async pageStaysOnScreen(): Promise<boolean> {
    if (this.menuInLayer || layerMenuPage(this.app) !== null) return true
    return this.panel.pageInDom()
  }

  /**
   * Move main's test clock past the click guard, the double-click window of the last confirming click and the
   * double-press interval after a send in which a key confirm is dropped (025-FR-047, 025-FR-049), so the next page
   * click or Enter counts – instead of waiting them out.
   */
  async passClickWindows(): Promise<void> {
    const tabId = await this.panel.tabId()
    const routing = await testHook<{ clickGuardUntil: number; ignoreClicksUntil: number; ignoreKeyConfirmsUntil: number }>(
      this.app,
      'browserInput',
      'routingState',
      tabId
    )
    const now = await testHook<number>(this.app, 'clock', 'now')
    const until = Math.max(routing.clickGuardUntil, routing.ignoreClicksUntil, routing.ignoreKeyConfirmsUntil)
    if (until >= now) await testHook(this.app, 'clock', 'advance', until - now + 1)
  }

  /**
   * A user's click on the page area at the page's CSS point (`x`, `y`) while the Select menu holds the page. Without
   * the menu layer the page area shows the still image, in Erfana's window, so the click lands there; in the menu
   * layer (#530 D14) the page itself stays on screen, so the click reaches the page's view, the way the mouse does.
   */
  async clickPageWhileHeld(x: number, y: number): Promise<void> {
    if (!this.menuInLayer) {
      // The live page of the `<webview>` host takes the click itself, as in the layer: past the double-click window.
      if (await this.pageStaysOnScreen()) await this.passClickWindows()
      const area = await this.panel.placeholder.boundingBox()
      expect(area, 'the page area is laid out').not.toBeNull()
      await this.panel.window.mouse.click(area!.x + x, area!.y + y)
      return
    }
    // A user's click comes after the double-click window of the click that confirmed (025-FR-049): a press on the
    // page within it is the second half of that double-click, and is dropped.
    await this.passClickWindows()
    const tabId = await this.panel.tabId()
    const at = await browserHook<{ x: number; y: number }>(this.app, 'toView', tabId, x, y)
    const p = { x: Math.round(at.x), y: Math.round(at.y) }
    await this.pageInput([
      { type: 'mouseMove', ...p },
      { type: 'mouseDown', ...p, button: 'left', clickCount: 1 },
      { type: 'mouseUp', ...p, button: 'left', clickCount: 1 }
    ])
  }

  /**
   * Click `target` – a control in the app window, outside the Select menu – as the mouse does. A real click on the
   * window gives it the keyboard first, which closes a layer menu ("a click anywhere else", `MenuLayerHost`);
   * Playwright's click reaches the window's DOM only and moves no OS focus, so in the menu layer the window is given
   * the keys first, as that click would. Without the layer a plain click.
   */
  async clickInWindow(target: Locator): Promise<void> {
    if (this.menuInLayer && (await new MenuLayerPage(this.app).state()).menuOpen) {
      await this.app.evaluate(async ({ BrowserWindow }) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        BrowserWindow.getAllWindows()[0].webContents.focus()
      })
    }
    await target.click()
  }

  /**
   * A key press while the Select menu has the keys: into the menu layer where it is drawn there (the OS gives that
   * view the keyboard; Playwright's own keyboard reaches only the window it drives), else the window's keyboard.
   *
   * @param key - A Playwright key name (`Escape`, `ArrowDown`, `Enter`, `Tab`, a letter) or chord (`Control+E`)
   */
  async pressInMenu(key: string): Promise<void> {
    if (this.menuInLayer) await new MenuLayerPage(this.app).press(key)
    else await this.panel.window.keyboard.press(key)
  }

  /**
   * Raw key events (`sendInputEvent` shapes) to whatever holds the Select menu's keys: the menu layer's view, else
   * the app window's `webContents` – for what Playwright's keyboard cannot send, such as auto-repeats.
   */
  async menuInput(events: ReadonlyArray<Record<string, unknown> & { type: string }>): Promise<void> {
    if (this.menuInLayer) {
      await new MenuLayerPage(this.app).input(events)
      return
    }
    await this.app.evaluate(async ({ BrowserWindow }, list) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      const contents = BrowserWindow.getAllWindows()[0].webContents
      for (const e of list) contents.sendInputEvent(e as unknown as Parameters<typeof contents.sendInputEvent>[0])
    }, events)
  }

  /**
   * A key press where the keys are now: into the layer menu while main sees it focused, else the app window –
   * for a second key that may land after the menu closed (a double Enter).
   */
  async pressWhereKeysAre(key: string): Promise<void> {
    if (this.menuInLayer && (await new MenuLayerPage(this.app).state()).menuFocused) await new MenuLayerPage(this.app).press(key)
    else await this.panel.window.keyboard.press(key)
  }

  /**
   * Select mode just went on (`on` true) or off: wait until the violet label's row has moved the page and pass the
   * click guard that move armed (`settleSelectMode`), so the next confirm or click counts.
   */
  async settle(on = true): Promise<void> {
    await settleSelectMode(
      {
        app: this.app,
        tabId: await this.panel.tabId(),
        webContentsId: (await this.panel.hookTab()).webContentsId,
        labelRow: this.panel.root.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL_ROW),
        pageArea: this.panel.placeholder
      },
      on
    )
  }

  /** The pointer and keys inside the page. */
  async driver(): Promise<PickDriver> {
    return new PickDriver(this.app, this.panel.window, await this.panel.page())
  }

  /**
   * With Select mode on and the page settled under the violet label's row ({@link settle}), hover `selector` (its
   * box read again on each try, so a layout shift cannot leave the pointer on a neighbour) and open the Select menu
   * for it from the keyboard: Return selects the outlined element – its "…" bubble shows, no menu opens – and
   * Return again on the selected element opens the menu (owner decisions 2026-12-16). The label row's arrival moved
   * the page under the pointer, and a confirm inside that click guard is dropped as "the page moved" (025-FR-047,
   * S-29): main's clock is stepped past it first ({@link passClickWindows}), as `browser-send.e2e.ts` does.
   */
  async confirm(selector: string, labelPrefix: string): Promise<void> {
    const driver = await this.driver()
    await expect.poll(async () => (await driver.state()).active, { timeout: PICK_WAIT_MS }).toBe(true)
    await this.settle()
    const shown = await driver.hoverSelector(selector, labelPrefix)
    await this.passClickWindows()
    await this.selectAndOpenByKey(shown.box, () => driver.key('Return'))
  }

  /**
   * Open the Select menu for the outlined element by key: `press` (Return, or Ctrl/Cmd+E) selects it, the test waits
   * until its "…" bubble is drawn – main has selected it – and the same key again on the selected element opens the
   * menu (owner decisions 2026-12-16).
   *
   * @param outlined - The outlined element's top-level box (page CSS px), as the `pick` hook's highlight gives it
   */
  async selectAndOpenByKey(outlined: Box | null, press: () => Promise<void>): Promise<void> {
    expect(outlined, 'an element is outlined').not.toBeNull()
    // Already selected (the selection stays after a send): the key opens the menu at once. Asked of main, as its
    // confirm key decides (`PickSelected.keyConfirm`): a bubble on screen may be the one of the element selected
    // before, drawn where this one's would be (two stacked boxes), and one press would then only select.
    if (await mainHook<boolean>(this.app, 'pick', 'selectedIsOutlined', await this.panel.tabId())) {
      await press()
      await this.waitForMenu()
      return
    }
    await this.selectByKey(outlined, press)
    await press()
    await this.waitForMenu()
  }

  /**
   * Select the outlined element by key – `press` (Return, Ctrl/Cmd+E) on an element not yet selected – and wait until
   * its "…" bubble is drawn, then step main's clock past the key windows, so the next confirm key counts.
   */
  async selectByKey(outlined: Box | null, press: () => Promise<void>): Promise<void> {
    expect(outlined, 'an element is outlined').not.toBeNull()
    // Read while the page still runs: the select holds it (owner decision D9), and the bubble is then looked for with this.
    await this.pageView()
    await press()
    await this.waitForBubble(outlined!)
    await this.passClickWindows()
  }

  /** Wait until the "…" bubble of the element selected at `selected` (top-level box, page CSS px) is drawn; its centre in the page view's DIP. */
  waitForBubble(selected: Box, words = false): Promise<ViewPoint> {
    return this.bubble.wait(selected, words)
  }

  /** One read of {@link waitForBubble}: the bubble's centre (page view DIP) when it is drawn now, else null. */
  readBubble(selected: Box, words = false): Promise<ViewPoint | null> {
    return this.bubble.read(selected, words)
  }

  /** Wait until the "…" bubble of the element that was selected at `selected` is no longer drawn (Esc cleared it, say). */
  waitForNoBubble(selected: Box): Promise<void> {
    return this.bubble.waitForNone(selected)
  }

  /** The page's viewport in CSS px ({@link PickBubble.pageView}): read while the page runs, remembered for a held page. */
  pageView(): Promise<PageView> {
    return this.bubble.pageView()
  }

  /**
   * Click the "…" bubble of the element selected at `selected` (top-level box, page CSS px) once it is drawn, and
   * wait for the Select menu it opens. The click that selected is not the first half of a double click with this one
   * (025-FR-049): main's clock is stepped past that window first.
   */
  async openBubble(selected: Box, words = false): Promise<ViewPoint> {
    const at = await this.waitForBubble(selected, words)
    await this.passClickWindows()
    await this.pageInput([
      { type: 'mouseMove', x: at.x, y: at.y },
      { type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1 },
      { type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1 }
    ])
    await this.waitForMenu()
    return at
  }

  /** The page's selected words' last line (page CSS px, top document), where their "…" bubble goes; null with nothing selected. */
  selectedWordsLastLine(): Promise<Box | null> {
    return this.bubble.wordsLastLine()
  }

  /** Raw input events to the page's `webContents` (page view DIP), in order. */
  async pageInput(events: ReadonlyArray<Record<string, unknown> & { type: string }>): Promise<void> {
    const contentsId = (await this.panel.hookTab()).webContentsId
    await this.app.evaluate(
      async ({ webContents }, [id, list]) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        const contents = webContents.fromId(id)
        if (contents === undefined || contents === null) throw new Error('The page is gone')
        for (const e of list) contents.sendInputEvent(e as unknown as Parameters<typeof contents.sendInputEvent>[0])
      },
      [contentsId, events] as const
    )
  }
}
