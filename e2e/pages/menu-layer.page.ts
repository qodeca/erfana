// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer (#530 plan slice 12, design D14), read and driven through
 * main's `menuLayer` test hook (`src/main/testHooks/menuLayerHook.ts`): the
 * layer views have no Playwright page of their own.
 *
 * The layer is on for macOS and Linux and off on Windows; any platform can
 * force it with `ERFANA_MENU_LAYER=0` or `=1` in the environment the suite
 * runs under (the fixtures pass `ERFANA_*` through). The fixtures launch with
 * it off unless `ERFANA_E2E_MENU_LAYER=1` (`defaultMenuLayer`). Specs read
 * {@link MenuLayerPage.isOn} and assert the path the window takes – the
 * layer, or the DOM menu over the page's still picture.
 */
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { testHook } from './browser-page.page'

/** How long a layer surface may take to come and go. */
export const LAYER_WAIT_MS = 10_000

/** How long one press on a layer menu item may take (it is enabled and in view when pressed). */
const CHOOSE_CLICK_MS = 2_000

export interface LayerViewState {
  readonly ready: boolean
  readonly visible: boolean
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  /** When the view's pointer guard ends, on main's test clock: a press before then is dropped (QG SEC-6). */
  readonly pointerGuardEndsAt: number
}

/** The menu layer's own page (`menuLayer.html?surface=menu`): Playwright lists every `webContents` as a window. */
const LAYER_MENU_PAGE = /\/menuLayer\.html\?(?:.*&)?surface=menu(?:&|$)/

/**
 * The page the menu layer draws menus in, or `null` where the layer does not run (Windows, `ERFANA_MENU_LAYER=0` –
 * the fixtures' default unless `ERFANA_E2E_MENU_LAYER=1`). A locator on it reads a layer menu as a user sees it.
 *
 * @param app - The launched app (one main window: the first layer page found is its)
 * @returns The layer's menu page, or `null`
 */
export function layerMenuPage(app: ElectronApplication): Page | null {
  return app.windows().find((page) => LAYER_MENU_PAGE.test(page.url())) ?? null
}

/** The menu layer's menu page in the same app as `window`, or null where the window has no layer. */
export function layerMenuPageOf(window: Page): Page | null {
  return window.context().pages().find((page) => LAYER_MENU_PAGE.test(page.url())) ?? null
}

/** Playwright key names as the layer hook's `sendInputEvent` key codes. */
const LAYER_KEY_CODES: Readonly<Record<string, string>> = { ArrowDown: 'Down', ArrowUp: 'Up', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return' }

/** Playwright modifier names as `sendInputEvent` modifiers. */
const LAYER_MODIFIERS: Readonly<Record<string, string>> = { Control: 'control', Meta: 'meta', Shift: 'shift', Alt: 'alt', ControlOrMeta: process.platform === 'darwin' ? 'meta' : 'control' }

export interface MenuLayerState {
  readonly installed: boolean
  readonly menuOpen: boolean
  /** The menu view has keyboard focus, as main sees it (not `document.hasFocus()`, which Playwright emulates). */
  readonly menuFocused: boolean
  readonly menu: LayerViewState | null
  readonly toast: LayerViewState | null
  readonly status: { readonly menu: boolean; readonly toast: boolean; readonly label: boolean }
}

export interface LayerMenuItem {
  readonly role: string | null
  readonly text: string
  readonly disabled: boolean
  readonly checked: string | null
  readonly testId: string | null
  readonly focused: boolean
}

export interface LayerMenu {
  readonly label: string | null
  readonly items: readonly LayerMenuItem[]
}

export interface LabelState {
  readonly visible: boolean
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null
  readonly text: string | null
}

/**
 * Wait until a press on `item`, in a menu drawn in the window's DOM, counts. Over a `<webview>` page such a menu
 * drops every press for its first 500 ms, by design (`usePagePointerGuard`, G-28): a test that clicks sooner than a
 * person can is dropped too. Asked of the guard itself – it cancels a guarded event, so a cancelable `auxclick`,
 * which nothing in Erfana handles, comes back uncancelled once the guard ended. At once where nothing is guarded.
 *
 * @param item - The menu item about to be pressed
 */
export async function waitOutDomMenuGuard(item: Locator): Promise<void> {
  await expect
    .poll(() => item.evaluate((el) => el.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true }))), {
      timeout: LAYER_WAIT_MS,
      intervals: [50, 100],
      message: 'the menu over the page takes presses'
    })
    .toBe(true)
}

export class MenuLayerPage {
  constructor(private readonly app: ElectronApplication) {}

  state(): Promise<MenuLayerState> {
    return testHook<MenuLayerState>(this.app, 'menuLayer', 'state')
  }

  /** Whether menus are drawn in the layer in this run; waits for the layer's pages to boot first. */
  async isOn(): Promise<boolean> {
    const first = await this.state()
    if (!first.installed) return false
    await expect.poll(async () => (await this.state()).status.menu, { timeout: LAYER_WAIT_MS, message: 'the menu layer booted' }).toBe(true)
    return true
  }

  menu(): Promise<LayerMenu | null> {
    return testHook<LayerMenu | null>(this.app, 'menuLayer', 'menu')
  }

  toasts(): Promise<readonly string[]> {
    return testHook<readonly string[]>(this.app, 'menuLayer', 'toasts')
  }

  /** Wait until the layer menu is shown with `count` items, and answer it. */
  async waitForMenu(count?: number): Promise<LayerMenu> {
    await expect.poll(async () => (await this.state()).menu?.visible ?? false, { timeout: LAYER_WAIT_MS, message: 'the layer menu is shown' }).toBe(true)
    let menu: LayerMenu | null = null
    await expect
      .poll(
        async () => {
          menu = await this.menu()
          return count === undefined ? menu !== null : menu?.items.length === count
        },
        { timeout: LAYER_WAIT_MS, message: 'the layer menu drew its items' }
      )
      .toBe(true)
    return menu as unknown as LayerMenu
  }

  async waitForMenuGone(): Promise<void> {
    await expect
      .poll(async () => {
        const state = await this.state()
        return state.menuOpen || (state.menu?.visible ?? false)
      }, { timeout: LAYER_WAIT_MS, message: 'the layer menu went' })
      .toBe(false)
  }

  /**
   * A real pointer press on the item labelled `label`. The layer ignores presses for 500 ms after it shows (QG
   * SEC-6), so this presses until the menu goes – condition-based, never a fixed sleep.
   */
  async chooseByPointer(label: string): Promise<void> {
    await expect
      .poll(
        async () => {
          const state = await this.state()
          if (!state.menuOpen) return true
          await testHook<boolean>(this.app, 'menuLayer', 'pressMenuItem', label)
          return !(await this.state()).menuOpen
        },
        { timeout: LAYER_WAIT_MS, intervals: [100, 200, 250], message: `the layer item "${label}" was chosen` }
      )
      .toBe(true)
  }

  /**
   * Choose `item` – an item of the open layer menu, a locator on {@link layerMenuPage} – with a real click, as a user
   * does. The layer drops presses for 500 ms after it shows and after every change of its items (QG SEC-6): the guard
   * is waited out on main's clock first ({@link waitOutPointerGuard}), and the click is made again only when the layer page saw no `click` – the
   * press was dropped. A press that landed reaches the page as a `click`, so it is never made twice, even when the
   * app keeps the menu open after it (a send in progress re-focuses it and re-arms the guard). A disabled item is
   * waited for.
   *
   * @param item - The item, located in the layer's page
   * @param what - The item's name, for the failure message
   */
  async chooseItem(item: Locator, what: string): Promise<void> {
    const page = layerMenuPage(this.app)
    expect(page, 'the menu layer runs').not.toBeNull()
    await expect(item).toBeVisible({ timeout: LAYER_WAIT_MS })
    // Count the clicks that reach the layer page from now on (the listener is installed once per page).
    await page!.evaluate(() => {
      const w = window as unknown as { __e2eLayerClicks?: number; __e2eLayerClickHook?: boolean }
      w.__e2eLayerClicks = 0
      if (w.__e2eLayerClickHook !== true) {
        w.__e2eLayerClickHook = true
        document.addEventListener('click', () => (w.__e2eLayerClicks = (w.__e2eLayerClicks ?? 0) + 1), true)
      }
    })
    const landed = async (): Promise<boolean> => (await page!.evaluate(() => (window as unknown as { __e2eLayerClicks?: number }).__e2eLayerClicks ?? 0)) > 0
    await expect
      .poll(
        async () => {
          if (await landed()) return true
          if (!(await this.state()).menuOpen) return true
          const disabled = await item.getAttribute('aria-disabled', { timeout: CHOOSE_CLICK_MS }).catch(() => null)
          if (disabled === 'true') return false
          await this.waitOutPointerGuard()
          await item.click({ timeout: CHOOSE_CLICK_MS }).catch(() => undefined)
          return landed()
        },
        // As long as a plain click may wait for its item to be enabled.
        { timeout: 3 * LAYER_WAIT_MS, intervals: [50, 100, 200], message: `the layer item "${what}" was chosen` }
      )
      .toBe(true)
  }

  /**
   * Before typing key by key into something an item of a layer menu opened: main sees the app window focused (the
   * layer handed it the keys, QG A9), and `window` has drawn two frames since, so that focus change reached its page –
   * a late one would put the caret back mid-typing.
   */
  async waitForWindowKeys(window: Page): Promise<void> {
    await expect
      .poll(
        () =>
          this.app.evaluate(({ BrowserWindow }) => {
            const main = BrowserWindow.getAllWindows()[0]
            // The native window is the active one (under X11 that comes from the server, after main asked for it)
            // and its own webContents holds the keys inside it.
            return main.isFocused() && main.webContents.isFocused()
          }),
        { timeout: 3 * LAYER_WAIT_MS, message: 'the app window has the keys back' }
      )
      .toBe(true)
    await window.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  }

  /**
   * A real key press into the layer menu (`Down`, `Return`, `Escape`, `Tab`, a letter; Playwright's names too). A
   * Playwright chord (`Control+E`, `Meta+E`) is sent with its modifiers held, through {@link input}.
   */
  async press(key: string): Promise<void> {
    const parts = key.split('+')
    if (parts.length > 1 && parts[parts.length - 1] !== '') {
      const code = parts[parts.length - 1]
      const keyCode = LAYER_KEY_CODES[code] ?? code
      const modifiers = parts.slice(0, -1).map((mod) => LAYER_MODIFIERS[mod] ?? mod.toLowerCase())
      await this.input([
        { type: 'keyDown', keyCode, modifiers },
        { type: 'keyUp', keyCode, modifiers }
      ])
      return
    }
    expect(await testHook<boolean>(this.app, 'menuLayer', 'pressKey', LAYER_KEY_CODES[key] ?? key)).toBe(true)
  }

  /**
   * Raw input events (`sendInputEvent` shapes) to the layer's menu view, in order – the keys a user's keyboard
   * sends while the OS gives that view the keyboard: an auto-repeat (`modifiers: ['isautorepeat']`), a chord.
   *
   * @throws When the window has no menu layer
   */
  async input(events: ReadonlyArray<Record<string, unknown> & { type: string }>): Promise<void> {
    const sent = await this.app.evaluate(async ({ webContents }, [pattern, list]) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      const contents = webContents.getAllWebContents().find((c) => !c.isDestroyed() && new RegExp(pattern).test(c.getURL()))
      if (contents === undefined) return false
      for (const e of list) contents.sendInputEvent(e as unknown as Parameters<typeof contents.sendInputEvent>[0])
      return true
    }, [LAYER_MENU_PAGE.source, events] as const)
    expect(sent, 'the menu layer view takes the input').toBe(true)
  }

  /**
   * The layer menu's box in the app window's CSS px: the menu view's bounds (DIP, relative to the window's content
   * – the window's CSS px at zoom 100%) plus the menu's box inside that view.
   *
   * @param inView - The menu's box in the layer page's own CSS px
   */
  async inWindow(inView: { x: number; y: number; width: number; height: number }): Promise<{ x: number; y: number; width: number; height: number }> {
    const bounds = (await this.state()).menu?.bounds
    expect(bounds, 'the layer menu view has bounds').toBeDefined()
    return { x: bounds!.x + inView.x, y: bounds!.y + inView.y, width: inView.width, height: inView.height }
  }

  /**
   * Move main's test clock past the menu view's pointer guard, so the next real press counts (QG SEC-6: the layer
   * drops presses for 500 ms after it shows or its items change). Moves the clock only when the guard is still on,
   * and only that far – the click-window pass of the browser's Select mode does the same (`passClickWindows`).
   */
  async passPointerGuard(): Promise<void> {
    const until = (await this.state()).menu?.pointerGuardEndsAt ?? 0
    const now = await testHook<number>(this.app, 'clock', 'now')
    if (until >= now) await testHook(this.app, 'clock', 'advance', until - now + 1)
  }

  /**
   * Wait until main's clock is past the menu view's pointer guard (QG SEC-6), so the next real press counts. Unlike
   * {@link passPointerGuard} the clock is not moved: moving it fires every other main timer due by then too – the
   * capture's read deadlines right after a pick among them.
   */
  async waitOutPointerGuard(): Promise<void> {
    await expect
      .poll(
        async () => {
          const until = (await this.state()).menu?.pointerGuardEndsAt ?? 0
          return (await testHook<number>(this.app, 'clock', 'now')) > until
        },
        { timeout: LAYER_WAIT_MS, intervals: [50, 100], message: 'the layer pointer guard ended' }
      )
      .toBe(true)
  }

  async waitForToasts(visible: boolean): Promise<void> {
    await expect.poll(async () => (await this.state()).toast?.visible ?? false, { timeout: LAYER_WAIT_MS, message: `the toast layer is ${visible ? 'shown' : 'hidden'}` }).toBe(visible)
  }

  label(tabId: string): Promise<LabelState | null> {
    return testHook<LabelState | null>(this.app, 'menuLayer', 'label', tabId)
  }

  /** Wait until the Select label over `tabId`'s page reads `text` and is shown (or, with `null`, is not shown). */
  async waitForLabel(tabId: string, text: string | RegExp | null): Promise<LabelState | null> {
    let last: LabelState | null = null
    await expect
      .poll(
        async () => {
          last = await this.label(tabId)
          if (text === null) return last === null || !last.visible
          if (last === null || !last.visible || last.text === null) return false
          return typeof text === 'string' ? last.text === text : text.test(last.text)
        },
        { timeout: LAYER_WAIT_MS, message: `the Select label over the page ${text === null ? 'is gone' : 'reads the words'}` }
      )
      .toBe(true)
    return last
  }
}
