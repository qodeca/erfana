// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The whole pick-and-send flow of one built-in browser tab, as a user drives
 * it (spec 025, 025-FR-025 to 025-FR-031, 025-FR-053, 025-FR-054,
 * 025-FR-065, 025-NFR-011): Erfana's controls through the DOM by role and
 * name, the page through main-side `webContents.sendInputEvent` (S-27), and
 * what main holds through the `pick` test hook.
 *
 * Builds on {@link BrowserPickUi} (the row, the Select menu and the prompt
 * dialog) and {@link PickDriver} (pointer, keys and the hook reads). Adds:
 *
 * - the menu's header (the element's label) and the dialog's field and
 *   buttons – there is no Parent, Child, path, ×, ← Actions or target
 *   chooser any more (#509);
 * - Select mode's violet label as the user reads it (#530), and a recorder
 *   that timestamps every change of it, so a note's duration is measured
 *   from when it showed to when it went – no timer decides;
 * - raw input to the page (right button, double click, drag, auto-repeat);
 * - {@link AgentTerminal}: the app's terminal with the echo stand-in agent
 *   (`cat`; `node` on Windows) in front – a stub
 *   agent that echoes what it is sent.
 *
 * Condition-based waits only.
 *
 * ```ts
 * const flow = await PickFlow.open(app, window)
 * await flow.load(url)
 * await flow.pickButton.click()
 * await flow.pickByClick('#save-label', 'span#save-label ')
 * ```
 */
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { BrowserTabUiPage, type BrowserPanelUi } from './browser-tab-ui.page'
import { BrowserPickUi } from './browser-pick-ui.page'
import { mainHook, PICK_WAIT_MS, type Box, type HookPickState, type PickDriver } from './browser-pick.page'
import { browserHook, testHook } from './browser-page.page'
import { TerminalPage } from './terminal.page'
import { ECHO_AGENT } from '../fixtures/browser/echoAgent'
import { browserLabelForms, type BrowserLabelInput } from '../../src/renderer/src/components/Panels/BrowserPanel/pickRow.logic'
import { EXEC_ACTION_CAP_MS, EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from '../utils/bounded-exec'
import { pageViewBox } from './pageViewBox'

export { PICK_WAIT_MS }

/** The platform's pick modifier for `sendInputEvent`, and the label `formatShortcut` renders. */
export const IS_MAC = process.platform === 'darwin'
export const MOD = IS_MAC ? 'meta' : 'control'
export const PICK_KEY_LABEL = IS_MAC ? '⌘E' : 'Ctrl+E'

/** One `webContents.sendInputEvent` argument (page CSS px at zoom 100%). */
export type PageInput = Record<string, unknown> & { type: string }

/** What {@link PickFlow.outlineBand} reads: the live outline's band, natively and as main drew it. Screen DIP. */
export interface OutlineBandRead {
  /** The page view on the screen. */
  view: Box
  /** Every band window over the page's window: shown or not, where, and its strip views (surface DIP). */
  windows: Array<{ visible: boolean; bounds: Box; views: Array<{ visible: boolean; rect: Box }> }>
  /** What main drew (surface bounds, strips in draw order with their tone, the colours), or null. */
  hook: { bounds: Box; strips: Array<{ tone: 'line' | 'fill'; rect: Box }>; colours: { line: string; fill: string | null } } | null
}

/** One change of the violet label, stamped with the window's `performance.now()`. */
export interface LabelChange {
  t: number
  text: string
}

interface LabelRecorder {
  __pickLabelLog?: Record<string, LabelChange[]>
}

/**
 * Select mode's violet label as the user reads it (#530): its one line, or '' while there is none (Select mode
 * off, or a dialog open). Run in the window on the panel's root, so it is passed as source text to the recorder.
 */
function readLabel(root: Element | null): string {
  const label = root?.querySelector('[data-testid="browser-select-label"]') ?? null
  return (label?.textContent ?? '').trim()
}

/**
 * The violet label's longest form – what a tab of normal width shows – for one state of Select mode, in the
 * renderer's own words (`browserLabelForms`). Defaults: Select mode on, focus in the page, no note, nothing
 * hovered.
 */
export function selectLabel(input: Partial<BrowserLabelInput> = {}): string {
  const forms = browserLabelForms({ on: true, held: false, place: 'page', note: null, capturing: false, hover: null, ...input })
  return forms[0] ?? ''
}

/** The pick-and-send flow of one browser panel. */
export class PickFlow {
  readonly ui: BrowserPickUi

  constructor(
    readonly app: ElectronApplication,
    readonly window: Page,
    readonly panel: BrowserPanelUi
  ) {
    this.ui = new BrowserPickUi(panel, app)
  }

  /** Open a new browser tab with the New browser tab button. */
  static async open(app: ElectronApplication, window: Page): Promise<PickFlow> {
    const panel = await new BrowserTabUiPage(app, window).openWithButton()
    return new PickFlow(app, window, panel)
  }

  tabId(): Promise<string> {
    return this.panel.tabId()
  }

  /**
   * Load `url` through the address bar and wait until it loaded. With
   * `pointer` (the default) the page is then shown to take pointer input –
   * which moves the mouse over it; pass `false` for a page the mouse never
   * touched.
   */
  async load(url: string, options: { pointer?: boolean } = {}): Promise<void> {
    await this.panel.load(url)
    await this.panel.waitForState({ committedUrl: url, loading: false })
    const page = await this.panel.page()
    // A project file is served from its folder's loopback server (ADR 0012), so the page's own `location` is that
    // address, never the file:// one the bar shows; the committed URL above already names the new document.
    if (url.startsWith('file:')) await page.waitFor(`document.readyState === 'complete'`, `loaded ${url}`)
    else await page.waitForLoaded(url)
    // A late web font reflows text, which moves elements between a read of their box and a hover.
    await page.waitFor(`document.fonts.status === 'loaded'`, 'fonts loaded')
    if (options.pointer !== false) await page.waitForInputReady()
  }

  driver(): Promise<PickDriver> {
    return this.ui.driver()
  }

  // ── Erfana's controls ───────────────────────────────────────────────────

  get pickButton(): Locator {
    return this.ui.pickButton
  }

  /** No visible status words `text` in the tab: the violet label and the toolbar (#530: no status bar). */
  async expectNoStatusText(text: string | RegExp): Promise<void> {
    await this.ui.expectNoStatusText(text)
  }

  get still(): Locator {
    return this.ui.still
  }

  get actions(): Locator {
    return this.ui.actions
  }

  get dialog(): Locator {
    return this.ui.dialog
  }

  get dialogContext(): Locator {
    return this.ui.dialogContext
  }

  /** Choose the Select menu's item `name` by pointer (`BrowserPickUi.chooseAction`). */
  chooseAction(name: string): Promise<void> {
    return this.ui.chooseAction(name)
  }

  /** A key press while the Select menu has the keys (`BrowserPickUi.pressInMenu`). */
  pressInMenu(key: string): Promise<void> {
    return this.ui.pressInMenu(key)
  }

  action(name: string): Locator {
    return this.ui.action(name)
  }

  get dialogField(): Locator {
    return this.dialog.getByRole('textbox')
  }

  get dialogSend(): Locator {
    return this.dialog.getByRole('button', { name: 'Send', exact: true })
  }

  get dialogCancel(): Locator {
    return this.dialog.getByRole('button', { name: 'Cancel', exact: true })
  }

  /** The page area's frame (`erf-brw-frame--pick` while picking with focus in the tab). */
  get frame(): Locator {
    return this.panel.root.locator('.erf-brw-frame')
  }

  /** Select mode's violet label above the page (#530). */
  get label(): Locator {
    return this.ui.label
  }

  /** The pick row's width in CSS px. */
  async rowWidth(): Promise<number> {
    return this.ui.row.evaluate((el) => el.getBoundingClientRect().width)
  }

  /**
   * Resize Erfana's window so the browser tab (its pick row) is `width` CSS
   * px wide, and wait until the row reports it.
   */
  async setTabWidth(width: number): Promise<void> {
    if (Math.abs((await this.rowWidth()) - width) > 0.5) {
      const delta = Math.round((await this.rowWidth()) - width)
      await this.app.evaluate(async ({ BrowserWindow }, d) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        const win = BrowserWindow.getAllWindows()[0]
        win.setMinimumSize(200, 200)
        const [w, h] = win.getSize()
        win.setSize(w - d, h)
      }, delta)
      // Until the layout settles: two reads in a row agree.
      let last = -1
      await expect
        .poll(
          async () => {
            const now = await this.rowWidth()
            const settled = now === last
            last = now
            return settled
          },
          { timeout: PICK_WAIT_MS, intervals: [100, 200, 300] }
        )
        .toBe(true)
    }
    // The editor area stops shrinking at the other panels' minimum sizes: the tab itself is then held to `width`.
    if (Math.abs((await this.rowWidth()) - width) > 0.5) {
      // Both widths are read in one call: a late window resize between two reads would skew the held width.
      await this.ui.row.evaluate((el, w) => {
        const root = el.closest<HTMLElement>('[data-browser-tab-id]')
        if (root === null) throw new Error('the pick row is outside a browser tab')
        const chrome = root.getBoundingClientRect().width - el.getBoundingClientRect().width
        root.style.width = `${w + chrome}px`
        root.style.flex = '0 0 auto'
      }, width)
    }
    await expect.poll(() => this.rowWidth(), { timeout: PICK_WAIT_MS }).toBeCloseTo(width, 0)
  }

  /** Select mode's violet label, or '' while there is none (#530). */
  async labelText(): Promise<string> {
    return this.panel.root.evaluate(readLabel)
  }

  async expectLabel(expected: string | RegExp): Promise<void> {
    await expect.poll(() => this.labelText(), { timeout: PICK_WAIT_MS }).toEqual(expected instanceof RegExp ? expect.stringMatching(expected) : expected)
  }

  // ── The label recorder ──────────────────────────────────────────────────

  /** Start timestamping every change of the violet label's text (the panel is observed: the label comes and goes). */
  async recordLabel(): Promise<void> {
    const tabId = await this.tabId()
    await this.panel.root.evaluate(
      (root, [id, readSource]) => {
        const w = window as unknown as LabelRecorder
        w.__pickLabelLog ??= {}
        const log: LabelChange[] = []
        w.__pickLabelLog[id] = log
        // The reader is shared with the Node side as source text.
        const read = new Function(`return (${readSource})`)() as (el: Element) => string
        const push = (): void => {
          const text = read(root)
          if (log.length === 0 || log[log.length - 1].text !== text) log.push({ t: performance.now(), text })
        }
        push()
        new MutationObserver(push).observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
      },
      [tabId, readLabel.toString()] as const
    )
  }

  async labelLog(): Promise<LabelChange[]> {
    const tabId = await this.tabId()
    return this.window.evaluate((id) => (window as unknown as LabelRecorder).__pickLabelLog?.[id] ?? [], tabId)
  }

  /**
   * How long the violet label read `text` (first time it showed after
   * `after`), waiting until it went. Measured on the window's clock.
   */
  async shownFor(text: string, after = 0): Promise<number> {
    const span = async (): Promise<number | null> => {
      const log = (await this.labelLog()).slice(after)
      const start = log.findIndex((c) => c.text === text)
      if (start < 0) return null
      const end = log.findIndex((c, i) => i > start && c.text !== text)
      return end < 0 ? null : log[end].t - log[start].t
    }
    await expect.poll(span, { timeout: PICK_WAIT_MS, message: `label "${text}" shown and gone` }).not.toBeNull()
    return (await span())!
  }

  // ── Main's state ────────────────────────────────────────────────────────

  async state(): Promise<HookPickState> {
    return mainHook(this.app, 'pick', 'state', await this.tabId())
  }

  /** The outlined element's top-level box (page CSS px), as main holds it, or null while nothing is outlined. */
  async highlightBox(): Promise<Box | null> {
    return (await mainHook<{ box: Box | null } | null>(this.app, 'pick', 'highlight', await this.tabId()))?.box ?? null
  }

  /**
   * Select the outlined element with an arrow, when nothing is selected yet: owner decision 2026-12-17 – with nothing
   * selected the first arrow selects the outlined element (its "…" bubble shows) and moves nothing; each later arrow
   * moves the selection. Waits for the bubble. A selection already there is kept, and no key is pressed.
   */
  async selectByArrow(key: 'Up' | 'Down' | 'Left' | 'Right' = 'Up'): Promise<void> {
    const box = await this.highlightBox()
    expect(box, 'an element is outlined').not.toBeNull()
    if ((await this.ui.readBubble(box!)) === null) await this.ui.selectByKey(box, () => this.key(key))
  }

  async highlightLabel(): Promise<string | null> {
    return (await mainHook<{ label: string } | null>(this.app, 'pick', 'highlight', await this.tabId()))?.label ?? null
  }

  /**
   * Wait until main has Select mode on (or off), then for the page to settle as the violet label's row comes (or
   * goes), passing the click guard that move armed (`BrowserPickUi.settle`) – so a confirm, or a plain click once
   * the mode is off, counts. A capture still held keeps the row after the mode ended (a dialog kept over a page
   * change), so then nothing moves and nothing is waited for.
   */
  async waitForActive(active: boolean): Promise<void> {
    await expect.poll(async () => (await this.state()).active, { timeout: PICK_WAIT_MS }).toBe(active)
    if (active || (await this.state()).capture === null) await this.ui.settle(active)
  }

  /**
   * Main's `frozen` (`HookPickState.frozen`): true once every frame's `Debugger.pause` has answered – the point
   * main announces "Page paused" – so from then on no page script runs until the page resumes; false once the
   * resume has finished.
   */
  async waitForFrozen(frozen: boolean): Promise<void> {
    await expect.poll(async () => (await this.state()).frozen, { timeout: PICK_WAIT_MS }).toBe(frozen)
  }

  async isPageFocused(): Promise<boolean> {
    return testHook<boolean>(this.app, 'browserInput', 'isPageFocused', await this.tabId())
  }

  async routing(): Promise<Record<string, unknown>> {
    return testHook(this.app, 'browserInput', 'routingState', await this.tabId())
  }

  /** Main's routing has keyboard focus in the page (the window is the OS key window under `needsOsFocus`). */
  async waitForPageFocus(): Promise<void> {
    await expect.poll(async () => (await this.routing()).focus, { timeout: PICK_WAIT_MS }).toBe('page')
  }

  /**
   * Move OS keyboard focus from the page's native view to Erfana's own
   * window, as a real click on Erfana's UI does (Playwright's clicks land in
   * the DOM only and leave the native focus in the page). Follow it with the
   * click on the control. A `<webview>` page has no native view: there the
   * window's focus leaves the page's element.
   */
  async focusErfana(): Promise<void> {
    await testHook(this.app, 'browserInput', 'focusAppWindow', await this.tabId())
    await this.window.evaluate(() => {
      const active = document.activeElement
      if (active instanceof HTMLElement && active.tagName === 'WEBVIEW') active.blur()
    })
    await expect.poll(async () => (await this.routing()).focus, { timeout: PICK_WAIT_MS }).not.toBe('page')
  }

  /**
   * The keyboard in the page after a Playwright click on Erfana's own controls: such a click leaves a native page
   * view its keys, while a `<webview>` page's element loses the window's focus to the control, and main's key guard
   * drops the page's keys until the user presses in it – so press there. {@link pageKeyLog} leaves that press out.
   */
  async keysBackInPage(): Promise<void> {
    if (!(await this.panel.pageInDom())) return
    await this.click(2, 2)
    await this.waitForPageFocus()
    // The page's own process hears of it a moment later, and drops keys until then.
    await (await this.panel.page()).waitFor('document.hasFocus()', 'the page has the keyboard')
  }

  /** What the page logged but focus changes, which are Erfana moving focus – and but {@link keysBackInPage}'s press. */
  async pageKeyLog(): Promise<Array<{ type: string; detail: string }>> {
    const pressed = await this.panel.pageInDom()
    return (await this.pageLog()).filter((e) => !['focusin', 'window-focus', 'window-blur'].includes(e.type) && !(pressed && /^(mouse|pointer|click)/.test(e.type)))
  }

  /**
   * Move main's test clock past the click guard and the double-click window
   * of the last confirming click (025-FR-047, 025-FR-049), so the next page
   * click counts – instead of waiting them out.
   */
  passClickWindows(): Promise<void> {
    return this.ui.passClickWindows()
  }

  // ── Input to the page (main-side sendInputEvent) ────────────────────────

  /** Send raw input events to the page's `webContents`, in order. */
  async input(events: PageInput[]): Promise<void> {
    const id = (await (await this.panel.hookTab())).webContentsId
    await this.app.evaluate(
      async ({ webContents }, [contentsId, list]) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        const contents = webContents.fromId(contentsId as number)
        if (contents === undefined || contents === null) throw new Error('The page is gone')
        for (const e of list as PageInput[]) contents.sendInputEvent(e as unknown as Parameters<typeof contents.sendInputEvent>[0])
      },
      [id, events] as const
    )
  }

  async move(x: number, y: number): Promise<void> {
    await this.input([{ type: 'mouseMove', x: Math.round(x), y: Math.round(y) }])
  }

  /**
   * Press and release `button` at (`x`, `y`); `count` 2 sends the second click of a double click too;
   * `modifiers` are held for the presses (a macOS Ctrl+click: `['control']`).
   */
  async click(x: number, y: number, button: 'left' | 'right' = 'left', count = 1, modifiers: readonly string[] = []): Promise<void> {
    const at = { x: Math.round(x), y: Math.round(y) }
    const held = modifiers.length === 0 ? {} : { modifiers }
    const events: PageInput[] = [{ type: 'mouseMove', ...at }]
    for (let i = 1; i <= count; i++) {
      events.push({ type: 'mouseDown', ...at, button, clickCount: i, ...held }, { type: 'mouseUp', ...at, button, clickCount: i, ...held })
    }
    await this.input(events)
  }

  async key(keyCode: string, modifiers: string[] = []): Promise<void> {
    await browserHook(this.app, 'key', await this.tabId(), keyCode, modifiers)
  }

  /** Press `keyCode` with `repeats` auto-repeats, then release it – to the page. */
  async keyWithRepeats(keyCode: string, repeats: number): Promise<void> {
    await testHook(this.app, 'browserInput', 'keyWithRepeats', await this.tabId(), keyCode, [], repeats)
  }

  /** A user's click on the page area while the Select menu holds the page (`BrowserPickUi.clickPageWhileHeld`). */
  clickPageWhileHeld(x: number, y: number): Promise<void> {
    return this.ui.clickPageWhileHeld(x, y)
  }

  /** Ctrl/Cmd+E to the page. */
  async pickKey(): Promise<void> {
    await this.key('e', [MOD])
  }

  /** The CSS-px box of `selector` in the page. */
  async rect(selector: string): Promise<Box> {
    return (await this.driver()).rect(selector)
  }

  /**
   * Hover the centre of `selector` and wait until the highlight label starts with `prefix`. The box is read again on
   * each try (as `PickDriver.hoverSelector` does): a page still being laid out – a tab just made narrower, the label's
   * row arriving – would leave the pointer where the element was. Returns the box the outline was drawn for.
   */
  async hover(selector: string, prefix: string): Promise<Box> {
    let box = await this.rect(selector)
    let step = 0
    await expect
      .poll(
        async () => {
          box = await this.rect(selector)
          const { x, y } = await this.aim(box)
          await this.move(x + (step++ % 2), y)
          return (await this.highlightLabel()) ?? ''
        },
        { timeout: PICK_WAIT_MS, message: `highlight ${prefix}` }
      )
      .toMatch(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    return box
  }

  /**
   * Hover the centre of `box` (read earlier with {@link rect}) and wait until the highlight label starts with
   * `prefix`. For a page that answers no script: one frozen for its selection (owner decision D9) or under a menu.
   */
  async hoverBox(box: Box, prefix: string): Promise<Box> {
    const { x, y } = await this.aim(box)
    // A page that never had the pointer may drop the first move (not ready for hit testing): send it again until it shows.
    let step = 0
    await expect
      .poll(
        async () => {
          await this.move(x + (step++ % 2), y)
          return (await this.highlightLabel()) ?? ''
        },
        { timeout: PICK_WAIT_MS, message: `highlight ${prefix}` }
      )
      .toMatch(new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    return box
  }

  /** Trust the fixtures' test CA in the browser session (the tab must exist), for `https://*.test` pages. */
  async trustTestCa(caPem: string): Promise<void> {
    await this.tabId()
    expect(await testHook<number>(this.app, 'site', 'trustTestCa', caPem)).toBeGreaterThan(0)
  }

  /**
   * In pick mode: hover `selector`, click it, and wait for the panel. When
   * keyboard focus came back to the tab from elsewhere (the terminal), the
   * first page click only gives the page focus (025-FR-048): that click is
   * made first, and shown to pick nothing.
   */
  /**
   * The centre of the part of `box` (page CSS px) inside the page's viewport – an element taller than the view is
   * aimed at what shows – in the view's DIP, as {@link move} and {@link click} take it: at a zoom or a
   * shrink-to-fit scale (Phone, Tablet) the two differ.
   */
  async aim(box: Box): Promise<{ x: number; y: number }> {
    // As last read while the page ran: one held for its selection (owner decision D9) answers no script.
    const { innerW: width, innerH: height } = await this.ui.pageView()
    const view = { width, height }
    const left = Math.max(box.x, 0)
    const top = Math.max(box.y, 0)
    const right = Math.min(box.x + box.width, view.width)
    const bottom = Math.min(box.y + box.height, view.height)
    return browserHook(this.app, 'toView', await this.tabId(), (left + right) / 2, (top + bottom) / 2)
  }

  /**
   * In Select mode: hover `selector`, select it with a left click – its "…" bubble shows and no menu opens (owner
   * decisions 2026-12-16) – then click the bubble and wait for the Select menu. `modifiers` are held for the
   * selecting click. When keyboard focus came back to the tab from elsewhere (the terminal), the first page click
   * only gives the page focus (025-FR-048): that click is made first, and shown to pick nothing. Returns the
   * element's box and where the bubble was clicked (page view DIP).
   */
  async pickByClick(selector: string, prefix: string, how: { readonly modifiers?: readonly string[] } = {}): Promise<Box> {
    return (await this.selectByClick(selector, prefix, how)).box
  }

  /**
   * {@link pickByClick}, also giving where the bubble was (page view DIP): the menu opens just below it.
   */
  async selectByClick(
    selector: string,
    prefix: string,
    how: { readonly modifiers?: readonly string[]; readonly open?: boolean } = {}
  ): Promise<{ box: Box; selected: Box; bubble: { x: number; y: number } | null }> {
    await this.waitForActive(true)
    const box = await this.hover(selector, prefix)
    const at = await this.aim(box)
    const routing = await this.routing()
    // Only focus that came back from outside the tab makes the first click a focusing one (025-FR-048); from the
    // tab's own controls (the toolbar, the menu just closed) a click on the page selects at once.
    if (routing.focus === 'out' || routing.firstClickOnlyFocuses === true) {
      await this.click(at.x, at.y)
      await expect
        .poll(async () => {
          const now = await this.routing()
          return now.focus === 'page' && now.firstClickOnlyFocuses === false
        }, { timeout: PICK_WAIT_MS })
        .toBe(true)
      expect((await this.state()).capture, 'the focusing click picked nothing').toBeNull()
      await this.passClickWindows()
    }
    // What the click selects: the outlined element.
    const selected = (await mainHook<{ box: Box | null } | null>(this.app, 'pick', 'highlight', await this.tabId()))?.box ?? null
    expect(selected, `${selector} is outlined`).not.toBeNull()
    // A new pick is never part of the double click that confirmed the last one (025-FR-049).
    await this.passClickWindows()
    await this.click(at.x, at.y, 'left', 1, how.modifiers ?? [])
    if (how.open === false) {
      await this.ui.waitForBubble(selected!)
      return { box, selected: selected!, bubble: null }
    }
    const bubble = await this.ui.openBubble(selected!)
    return { box, selected: selected!, bubble }
  }

  /**
   * In Select mode: hover `selector` and open the Select menu with Ctrl/Cmd+E – a confirm key, so the first press
   * selects the outlined element and the second, on the selected one, opens the menu (owner decisions 2026-12-16) –
   * then wait for the freeze.
   */
  async pickByShortcut(selector: string, prefix: string): Promise<Box> {
    await this.waitForActive(true)
    const box = await this.hover(selector, prefix)
    const selected = (await mainHook<{ box: Box | null } | null>(this.app, 'pick', 'highlight', await this.tabId()))?.box ?? null
    await this.ui.selectAndOpenByKey(selected, () => this.pickKey())
    await this.waitForFrozen(true)
    return box
  }

  /**
   * The live page as painted now (`webContents.capturePage`, engine overlay
   * included), as an RGBA reader in page CSS px.
   *
   * @param cssWidth - The page's `innerWidth`, read beforehand – required while the page is frozen, which runs no
   *   script (ADR 0008); otherwise read from the page now
   */
  async livePaint(cssWidth?: number): Promise<(x: number, y: number) => [number, number, number]> {
    const id = (await this.panel.hookTab()).webContentsId
    await installBoundedExec(this.app)
    const shot = await this.app.evaluate(
      async ({ webContents }, { contentsId, capMs, knownWidth }) => {
        const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
        const contents = webContents.fromId(contentsId)
        if (contents === undefined || contents === null) throw new Error('The page is gone')
        const image = await contents.capturePage()
        const size = image.getSize()
        const bitmap = image.toBitmap()
        const width = knownWidth ?? (await exec<number>(contents, 'innerWidth', capMs, 'livePaint'))
        return { width: size.width, height: size.height, data: bitmap.toString('base64'), cssWidth: width }
      },
      { contentsId: id, capMs: EXEC_READ_CAP_MS, knownWidth: cssWidth ?? null }
    )
    const data = Buffer.from(shot.data, 'base64')
    const scale = shot.width / (shot.cssWidth as number)
    // Skia's native order: BGRA.
    return (x, y) => {
      const i = (Math.round(y * scale) * shot.width + Math.round(x * scale)) * 4
      return [data[i + 2], data[i + 1], data[i]]
    }
  }

  /**
   * The still image's own pixels – the page as captured, without the Erfana
   * surfaces drawn over it – as an RGB reader in the page area's CSS px.
   * Read from the still's canvas, so a menu over the still does not hide what
   * the still holds.
   */
  async stillPaint(): Promise<(x: number, y: number) => [number, number, number]> {
    const shot = await this.still.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext('2d')
      if (context === null) throw new Error('the still has no 2D canvas')
      const rect = canvas.getBoundingClientRect()
      return { width: canvas.width, scale: canvas.width / rect.width, data: Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data) }
    })
    return (x, y) => {
      const i = (Math.round(y * shot.scale) * shot.width + Math.round(x * shot.scale)) * 4
      return [shot.data[i], shot.data[i + 1], shot.data[i + 2]]
    }
  }

  /**
   * Erfana's window as painted now (the still image and Erfana's surfaces),
   * as an RGB reader in the window's CSS px.
   */
  async windowPaint(): Promise<(x: number, y: number) => [number, number, number]> {
    await installBoundedExec(this.app)
    const shot = await this.app.evaluate(async ({ BrowserWindow }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const contents = BrowserWindow.getAllWindows()[0].webContents
      const image = await contents.capturePage()
      const size = image.getSize()
      return { width: size.width, data: image.toBitmap().toString('base64'), cssWidth: await exec<number>(contents, 'innerWidth', capMs, 'windowPaint') }
    }, EXEC_READ_CAP_MS)
    const data = Buffer.from(shot.data, 'base64')
    const scale = shot.width / shot.cssWidth
    return (x, y) => {
      const i = (Math.round(y * scale) * shot.width + Math.round(x * scale)) * 4
      return [data[i + 2], data[i + 1], data[i]]
    }
  }

  /**
   * The live pick outline as the user sees it: Erfana's band (ADR 0007
   * decision 6, amended 2026-11-05), a click-through child window of the
   * page's window holding one plain `View` per strip. The band never shows
   * in the page's `capturePage` (by design), so it is read natively, main-side:
   * the page view's place on the screen (window content bounds plus the
   * offsets of the views it sits in), every band window over that window
   * with its visibility, content bounds and strip views, and the tones and
   * colours main drew them in (the `pick` hook's `band`; a `View` has no
   * colour getter). All in screen DIP. `hook` is null when no band is drawn
   * (nothing outlined, or the engine's fallback outline on Wayland).
   */
  async outlineBand(): Promise<OutlineBandRead> {
    const tabId = await this.tabId()
    const contentsId = (await this.panel.hookTab()).webContentsId
    const box = await pageViewBox(this.app, contentsId)
    const native = await this.app.evaluate(({ BaseWindow, WebContentsView }, hostId) => {
      const host = BaseWindow.fromId(hostId)
      if (host === null || host.isDestroyed()) throw new Error(`Window ${hostId} is gone`)
      // The band's window has no webContents: a BaseWindow, not a BrowserWindow, holding plain views only. The
      // Select label's child window (#530 D14, `pickLabelWindow.ts`) is a BaseWindow too, but draws its words in a
      // WebContentsView: it is not a band.
      const bands = host
        .getChildWindows()
        .filter((w) => !w.isDestroyed() && !('webContents' in w) && !w.contentView.children.some((v) => v instanceof WebContentsView))
        .map((w) => ({
          visible: w.isVisible(),
          bounds: w.getContentBounds(),
          views: w.contentView.children.map((v) => ({ visible: v.getVisible(), rect: v.getBounds() }))
        }))
      return { bands }
    }, box.windowId)
    const view = { x: box.windowX + box.x, y: box.windowY + box.y, width: box.width, height: box.height }
    const hook = await mainHook<OutlineBandRead['hook']>(this.app, 'pick', 'band', tabId)
    return { view, windows: native.bands, hook }
  }

  /**
   * Record the page's `Debugger.paused` and `Debugger.resumed` events, per
   * session (`''` for the top document), as they reach the page's debugger
   * in main. Listening only: nothing is sent and nothing runs in the page.
   */
  async watchPauses(): Promise<void> {
    const id = (await this.panel.hookTab()).webContentsId
    await this.app.evaluate(({ webContents }, contentsId) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only record on main's globalThis
      const g = globalThis as any
      g.__pickPauses ??= {}
      const log: Array<{ method: string; session: string }> = (g.__pickPauses[contentsId] = [])
      webContents.fromId(contentsId)!.debugger.on('message', (_event, method, _params, sessionId) => {
        if (method === 'Debugger.paused' || method === 'Debugger.resumed') log.push({ method, session: sessionId ?? '' })
      })
    }, id)
  }

  /**
   * Record every `method` command Erfana's debugger session sends to this tab
   * from now on, with its session (`''` the top document) and params. Erfana's
   * session is the only caller of the tab's `debugger.sendCommand` (a unit
   * test pins that), so the record is Erfana's own state at the protocol level.
   */
  async watchCommands(method: string): Promise<void> {
    const id = (await this.panel.hookTab()).webContentsId
    await this.app.evaluate(({ webContents }, { contentsId, name }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only record on main's globalThis
      const g = globalThis as any
      g.__pickCommands ??= {}
      const log: Array<{ session: string; params: unknown }> = (g.__pickCommands[`${contentsId}|${name}`] = [])
      const dbg = webContents.fromId(contentsId)!.debugger
      const send = dbg.sendCommand.bind(dbg)
      dbg.sendCommand = (m: string, params?: object, sessionId?: string) => {
        if (m === name) log.push({ session: sessionId ?? '', params })
        return send(m, params, sessionId)
      }
    }, { contentsId: id, name: method })
  }

  /** The `method` commands {@link watchCommands} recorded, in order. */
  async commands(method: string): Promise<Array<{ session: string; params: unknown }>> {
    const id = (await this.panel.hookTab()).webContentsId
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only record on main's globalThis
    return this.app.evaluate((_e, key) => [...((globalThis as any).__pickCommands?.[key] ?? [])], `${id}|${method}`)
  }

  /** The events {@link watchPauses} recorded. */
  async pauses(): Promise<Array<{ method: string; session: string }>> {
    const id = (await this.panel.hookTab()).webContentsId
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only record on main's globalThis
    return this.app.evaluate((_e, contentsId) => [...((globalThis as any).__pickPauses?.[contentsId] ?? [])], id)
  }

  /** Run `code` in the (possibly cross-site) frame whose URL contains `frameUrl`, through main. */
  async frameEval<T>(frameUrl: string, code: string): Promise<T> {
    const id = (await this.panel.hookTab()).webContentsId
    await installBoundedExec(this.app)
    return (await this.app.evaluate(
      ({ webContents }, { contentsId, part, source, capMs }) => {
        const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
        const frame = webContents.fromId(contentsId)!.mainFrame.framesInSubtree.find((f) => f.url.includes(part))
        if (frame === undefined) throw new Error(`No frame with ${part}`)
        return exec(frame, source, capMs, `frameEval ${part}`)
      },
      { contentsId: id, part: frameUrl, source: code, capMs: EXEC_ACTION_CAP_MS }
    )) as T
  }

  /** Whether the page's audio is muted (`webContents.isAudioMuted`). */
  async audioMuted(): Promise<boolean> {
    const id = (await this.panel.hookTab()).webContentsId
    return this.app.evaluate(({ webContents }, contentsId) => webContents.fromId(contentsId)!.isAudioMuted(), id)
  }

  /** Run `code` in the page's main world. */
  async eval<T>(code: string): Promise<T> {
    return (await this.panel.page()).eval<T>(code)
  }

  /**
   * Send `script` to a page frozen under the Select menu or the prompt dialog (every confirm freezes, ADR 0008
   * amended 2026-12-13): no page script runs until the page resumes. `ran()` says whether the page has run it yet.
   * The hook's 5 s cap may reject the call meanwhile; the script stays queued in the page and runs once it resumes,
   * which the caller checks by its effect.
   */
  sendWhileFrozen(script: string): { ran: () => boolean } {
    let ran = false
    this.eval(script).then(
      () => (ran = true),
      () => undefined
    )
    return { ran: () => ran }
  }

  /** The page's `__fixture.log` types, in order. */
  async pageLog(): Promise<Array<{ type: string; detail: string }>> {
    return this.eval('window.__fixture.log.map(e => ({ type: e.type, detail: e.detail }))')
  }

  /** The held capture's id (main). */
  async captureId(): Promise<string> {
    await expect.poll(async () => (await this.state()).capture?.id ?? null, { timeout: PICK_WAIT_MS }).not.toBeNull()
    return (await this.state()).capture!.id
  }
}

/**
 * The app's own terminal (the target terminal of every browser tab) with
 * the echo stand-in agent in front: a non-shell foreground, as an agent is, that echoes every
 * prompt it is sent.
 */
export class AgentTerminal {
  readonly terminal: TerminalPage
  private terminalId: string | null = null

  constructor(
    private readonly window: Page,
    private readonly flow: PickFlow
  ) {
    this.terminal = new TerminalPage(window)
  }

  /** Open the terminal panel, start `cat`, and wait until the pick row names it. */
  /** The terminal's id (main). */
  get id(): string {
    if (this.terminalId === null) throw new Error('Start the terminal first')
    return this.terminalId
  }

  /** Open the terminal panel (its shell running) and learn its id. */
  async open(): Promise<void> {
    await this.terminal.open()
    this.terminalId = await this.window.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the preload bridge, untyped in e2e
      const listed = await (window as any).api.terminal.list()
      const ids: string[] = listed.success ? listed.terminals.map((t: { id: string }) => t.id) : []
      return ids[ids.length - 1] ?? null
    })
    if (this.terminalId === null) throw new Error('No terminal is open')
  }

  /**
   * Open the terminal panel and start the echo stand-in agent
   * ({@link ECHO_AGENT}); resolves once main reads it – by name – as the
   * agent. The name matters: on macOS and Linux `stty -echo` runs first and
   * reads as an agent too, and a prompt sent while it still runs is echoed
   * by the tty as well. With `focus: false` the command goes through the
   * terminal bridge, so keyboard focus stays where it is (an open pick menu
   * stays).
   */
  async start(options: { focus?: boolean } = {}): Promise<void> {
    if (this.terminalId === null) await this.open()
    if (options.focus === false) {
      await this.window.evaluate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the preload bridge, untyped in e2e
        ([id, command]) => (window as any).api.terminal.write(id, `${command}\r`),
        [this.id, ECHO_AGENT.command] as const
      )
    } else await this.terminal.sendCommand(ECHO_AGENT.command)
    const driver = await this.flow.driver()
    await expect
      .poll(async () => {
        const { kind, process } = await driver.targetStatus(this.id)
        return { kind, process }
      }, { timeout: PICK_WAIT_MS })
      .toEqual({ kind: 'agent', process: ECHO_AGENT.name })
  }

  /** The terminal's text. */
  async text(): Promise<string> {
    return (await this.terminal.readScreen()).lines.join('\n')
  }

  /** How many times `needle` shows in the terminal. */
  async count(needle: string): Promise<number> {
    return (await this.text()).split(needle).length - 1
  }

  /**
   * Wait until a send reached this terminal: the one context file `projectRoot` did not have in `before` was
   * written, and the prompt the echo agent shows names it (every browser prompt names its context file).
   */
  async waitForSend(projectRoot: string, before: readonly string[]): Promise<{ name: string; text: string; screenshot: string }> {
    const capture = await newCapture(projectRoot, before)
    await expect
      .poll(() => this.count(capture.name), { timeout: PICK_WAIT_MS, message: `the prompt naming ${capture.name} reached the terminal` })
      .toBeGreaterThan(0)
    return capture
  }
}

/** The keyboard methods the no-key trap replaces. */
const TRAPPED_KEYBOARD = ['press', 'down', 'up', 'type', 'insertText'] as const

/**
 * The no-key trap of 025-AC-083: once armed, any key press fails the test at
 * once – Playwright's `keyboard.press`/`down`/`up`/`type`/`insertText` in
 * Erfana's window throw, and a keyboard `sendInputEvent` to the page (S-27)
 * throws in main and is recorded. `fill` stays allowed (typing the
 * instruction is the one allowed key use, 025-NFR-011). Arm it after the
 * setup that types (starting the stub agent).
 */
export class NoKeyTrap {
  private constructor(
    private readonly app: ElectronApplication,
    private readonly window: Page,
    private readonly contentsId: number
  ) {}

  static async arm(app: ElectronApplication, window: Page, flow: PickFlow): Promise<NoKeyTrap> {
    const contentsId = (await flow.panel.hookTab()).webContentsId
    for (const method of TRAPPED_KEYBOARD) {
      ;(window.keyboard as unknown as Record<string, unknown>)[method] = async (): Promise<never> => {
        throw new Error(`no-key trap: keyboard.${method} in a pointer-only walk`)
      }
    }
    await app.evaluate(({ webContents }, id) => {
      const contents = webContents.fromId(id)!
      const g = globalThis as unknown as { __keyTrap?: Record<number, string[]> }
      g.__keyTrap = { ...g.__keyTrap, [id]: [] }
      const send = contents.sendInputEvent.bind(contents)
      contents.sendInputEvent = (event) => {
        if (/^(keyDown|keyUp|rawKeyDown|char)$/i.test(event.type)) {
          g.__keyTrap![id]!.push(event.type)
          throw new Error(`no-key trap: sendInputEvent ${event.type} in a pointer-only walk`)
        }
        send(event)
      }
    }, contentsId)
    return new NoKeyTrap(app, window, contentsId)
  }

  /** No keyboard event reached the page through `sendInputEvent` since the trap was armed. */
  async expectNoKeys(): Promise<void> {
    const seen = await this.app.evaluate((_e, id) => (globalThis as unknown as { __keyTrap?: Record<number, string[]> }).__keyTrap?.[id] ?? [], this.contentsId)
    expect(seen, 'keyboard sendInputEvent in a pointer-only walk').toEqual([])
  }

  /** Whether the window's keyboard is trapped (a control: the trap is armed). */
  async expectArmed(): Promise<void> {
    await expect(this.window.keyboard.press('a')).rejects.toThrow(/no-key trap/)
    await expect(this.app.evaluate(async ({ webContents }, id) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      return webContents.fromId(id)!.sendInputEvent({ type: 'keyDown', keyCode: 'a' })
    }, this.contentsId)).rejects.toThrow(
      /no-key trap/
    )
    // The control's own key is the one recorded: clear it.
    await this.app.evaluate((_e, id) => {
      ;(globalThis as unknown as { __keyTrap: Record<number, string[]> }).__keyTrap[id] = []
    }, this.contentsId)
  }
}

/** The capture folder of a project. */
export function capturesDir(projectRoot: string): string {
  return path.join(projectRoot, '.erfana', 'browser', 'captures')
}

/** The context files written in `projectRoot`, oldest name first. */
export async function contextFiles(projectRoot: string): Promise<string[]> {
  return (await fs.readdir(capturesDir(projectRoot)).catch(() => [] as string[])).filter((f) => f.endsWith('.md')).sort()
}

/** Every capture file (context, screenshot, crop) in `projectRoot`. */
export async function captureFiles(projectRoot: string): Promise<string[]> {
  return (await fs.readdir(capturesDir(projectRoot)).catch(() => [] as string[])).sort()
}

/** Wait for the context file `after` did not have, and return its text and its screenshot's path. */
export async function newCapture(projectRoot: string, after: readonly string[]): Promise<{ name: string; text: string; screenshot: string }> {
  await expect.poll(async () => (await contextFiles(projectRoot)).filter((f) => !after.includes(f)).length, { timeout: PICK_WAIT_MS }).toBe(1)
  const name = (await contextFiles(projectRoot)).find((f) => !after.includes(f))!
  // The store creates the file, then writes it: a read right after the name shows up can find it empty.
  let text = ''
  await expect
    .poll(async () => (text = await fs.readFile(path.join(capturesDir(projectRoot), name), 'utf8')), {
      timeout: PICK_WAIT_MS,
      message: `${name} names its screenshot`
    })
    .toMatch(/^- Screenshot: .+$/m)
  const shot = /^- Screenshot: (.+)$/m.exec(text)![1]!
  return { name, text, screenshot: path.join(projectRoot, shot) }
}

/** The capture facts' numbers: the element box (top-level CSS px) and the device pixel ratio. */
export function captureBox(text: string): { box: Box; dpr: number } {
  const m = /^- Element box \(top-level viewport, CSS px\): x (-?[\d.]+), y (-?[\d.]+), width ([\d.]+), height ([\d.]+)$/m.exec(text)
  const dpr = /^- Device pixel ratio: ([\d.]+)$/m.exec(text)
  if (m === null || dpr === null) throw new Error('No element box or device pixel ratio in the context file')
  return { box: { x: +m[1], y: +m[2], width: +m[3], height: +m[4] }, dpr: +dpr[1] }
}

/** A PNG on disk, decoded in main (`nativeImage`): its size and an RGB reader in device px. */
export async function readPng(
  app: ElectronApplication,
  file: string
): Promise<{ width: number; height: number; at: (x: number, y: number) => [number, number, number] }> {
  const load = (): Promise<{ width: number; height: number; data: string }> =>
    app.evaluate(({ nativeImage }, f) => {
      const image = nativeImage.createFromPath(f)
      const size = image.getSize()
      return { width: size.width, height: size.height, data: image.toBitmap().toString('base64') }
    }, file)
  // The context file can land before the screenshot is fully written: wait for a whole bitmap.
  await expect
    .poll(async () => {
      const s = await load()
      return s.width > 0 && Buffer.from(s.data, 'base64').length === s.width * s.height * 4
    }, { timeout: PICK_WAIT_MS, message: `${file} fully written` })
    .toBe(true)
  const shot = await load()
  const data = Buffer.from(shot.data, 'base64')
  return {
    width: shot.width,
    height: shot.height,
    at: (x, y) => {
      const i = (Math.round(y) * shot.width + Math.round(x)) * 4
      return [data[i + 2], data[i + 1], data[i]]
    }
  }
}

/** `colour` within `tolerance` of `want` on every channel. */
export function near(colour: readonly number[], want: readonly number[], tolerance: number): boolean {
  return colour.every((v, i) => Math.abs(v - want[i]) <= tolerance)
}
