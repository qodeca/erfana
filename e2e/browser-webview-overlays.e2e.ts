// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Erfana's surfaces as DOM over a `<webview>` page (engine plan A7, `docs/engine/plan/03-app-migration.md` § P7;
 * check G-28 of `04-security.md` § 6).
 *
 * - Stacking: the find bar and the address suggestions paint above the page – `document.elementFromPoint`
 *   over the page area answers the surface, not the page host.
 * - G-28: a page menu opened under the pointer drops a real click on an item for 500 ms; after that the
 *   same click runs the item.
 * - No still picture is taken while a menu, the find bar or the suggestions are open over the page.
 * - A real click into the page closes an open DOM menu.
 * - A splitter drag beside the page keeps the page shown and live: it follows the drag, never a picture.
 *
 * Real OS input, as in `browser-webview-keys.e2e.ts`: `xdotool` on the worker's own X display on Linux,
 * HID-level `CGEvent`s on macOS (`e2e/utils/macosRealInput.ts`, in the Tart e2e VM), user32 `SendInput` on Windows
 * (`e2e/utils/windowsRealInput.ts`, in the Hyper-V e2e VM). macOS and Windows take the exclusive OS-focus lock, as
 * their input goes to the foreground window. Runs only on Erfana's own engine (`ERFANA_ENGINE=own`, where it must
 * not skip). Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { MacosRealInput } from './utils/macosRealInput'
import { WindowsRealInput } from './utils/windowsRealInput'

const WAIT_MS = 15_000
const GUARD_MS = 500

test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' } })
// macOS and Windows real input goes to the OS foreground window: no other e2e app may run, show or focus a window meanwhile.
test.use({ needsOsFocus: process.platform === 'darwin' || process.platform === 'win32' })

/** The platforms with a real-input path in this spec. */
const REAL_INPUT_PLATFORMS: readonly NodeJS.Platform[] = ['linux', 'darwin', 'win32']

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Fail on the own-engine lane instead of skipping (a skip would count as a pass there). */
async function needWebviewEngine(app: ElectronApplication, window: Page): Promise<void> {
  test.skip(!REAL_INPUT_PLATFORMS.includes(process.platform), 'real OS input: xdotool on Linux, CGEvent on macOS, SendInput on Windows')
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
  console.log(`[A7 engine] ${process.platform} Electron ${await app.evaluate(() => process.versions.electron)}`)
}

let appDisplay = ''

const xdotool = (...args: string[]): void => {
  execFileSync('xdotool', args, { env: { ...process.env, DISPLAY: appDisplay }, timeout: 30_000 })
}

/** macOS' input helper, built on first use (`swiftc`, once per source version). */
let macosInput: MacosRealInput | null = null
const onMacos = (): MacosRealInput => (macosInput ??= MacosRealInput.start())

/** Windows' input helper, one per worker, started on first use. */
let windowsInput: Promise<WindowsRealInput> | null = null
const onWindows = (): Promise<WindowsRealInput> => (windowsInput ??= WindowsRealInput.start())
test.afterAll(async () => {
  if (windowsInput !== null) (await windowsInput).stop()
  windowsInput = null
})

/**
 * Real OS input at screen points – the one per-OS switch: xdotool on Linux, CGEvent on macOS, SendInput on
 * Windows. Key names as xdotool spells them.
 */
const real = {
  key: async (name: string): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).key(name)
    if (process.platform === 'darwin') return onMacos().key(name)
    xdotool('key', name)
  },
  click: async (x: number, y: number, button: 'left' | 'right'): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).click(x, y, { right: button === 'right' })
    if (process.platform === 'darwin') return button === 'left' ? onMacos().click(x, y) : onMacos().rightClick(x, y)
    xdotool('mousemove', String(x), String(y), 'click', button === 'left' ? '1' : '3')
  }
}

/** macOS: move the real pointer to the screen's bottom-right corner, off the window at the work area's top left. */
async function parkPointerOffWindow(app: ElectronApplication): Promise<void> {
  const corner = await app.evaluate(({ screen }) => {
    const { bounds } = screen.getPrimaryDisplay()
    return { x: bounds.x + bounds.width - 1, y: bounds.y + bounds.height - 1 }
  })
  onMacos().move(corner.x, corner.y)
  const pointerOverWindow = (): Promise<boolean> =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const b = BrowserWindow.getAllWindows()[0]!.getBounds()
      const c = screen.getCursorScreenPoint()
      return c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height
    })
  await expect.poll(pointerOverWindow, { timeout: WAIT_MS, message: 'the pointer must rest off the window' }).toBe(false)
}

/**
 * Per-OS setup before the first real input: the X display on Linux; on Windows the window on the work area; on
 * macOS the window on the work area and the pointer off it.
 */
async function prepareRealInput(app: ElectronApplication): Promise<void> {
  if (process.platform === 'linux') {
    appDisplay = await app.evaluate(() => process.env.DISPLAY ?? '')
    expect(appDisplay).toMatch(/^:\d+/)
    return
  }
  if (process.platform === 'win32') {
    // Windows cascades each new window to the right; one that runs off the screen takes clicks at the screen's edge
    // (measured in the VM: x 1320, 1400 wide). Put it on the primary display's work area first.
    await app.evaluate(({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea
      const win = BrowserWindow.getAllWindows()[0]!
      const { width, height } = win.getBounds()
      win.setBounds({ x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
    })
    return
  }
  if (process.platform === 'darwin') {
    // A real click leaves the pointer over the middle of the next test's window, so the fixture moves that window
    // partly off the screen (as in browser-webview-keys.e2e.ts): put it on the work area, then park the pointer.
    await app.evaluate(({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea
      const win = BrowserWindow.getAllWindows()[0]!
      const { width, height } = win.getBounds()
      win.setBounds({ x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
    })
    await parkPointerOffWindow(app)
  }
}

/** Main's bounded run of `code` in the tab's page. */
async function inPage(app: ElectronApplication, code: string): Promise<unknown> {
  return app.evaluate(async ({ webContents }, { c, cap }) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    return wc === undefined ? 'no page' : exec(wc, c, cap, 'page probe')
  }, { c: code, cap: EXEC_ACTION_CAP_MS })
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const FIELD_PAGE = `document.body.innerHTML = '<input id="f" style="position:fixed;left:20px;top:20px;width:300px;height:40px">'; true`

const pageClip = (window: Page): Locator => window.locator('#erf-page-host [data-tab-id]').first()
const clipRect = (window: Page): Promise<Rect> => pageClip(window).evaluate((e) => e.getBoundingClientRect().toJSON() as Rect)
const rectOf = (target: Locator): Promise<Rect> => target.evaluate((e) => e.getBoundingClientRect().toJSON() as Rect)

/** Open a tab on a page with one text field; returns the tab id. */
async function openPage(app: ElectronApplication, window: Page, browserTabs: { navigate(id: string, url: string): Promise<unknown>; waitForState(id: string, s: object): Promise<unknown> }, url: string): Promise<string> {
  await prepareRealInput(app)
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(1)
  const tabId = (await pageClip(window).getAttribute('data-tab-id')) ?? ''
  await browserTabs.navigate(tabId, url)
  await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  await installBoundedExec(app)
  await inPage(app, FIELD_PAGE)
  await expect(pageClip(window)).toHaveAttribute('data-shown', 'true', { timeout: WAIT_MS })
  return tabId
}

/**
 * The screen point of window CSS point (`x`, `y`); physical pixels on Windows (`screen.dipToScreenPoint`). A point
 * off every display would be clamped to an edge, so it throws.
 */
async function screenAt(app: ElectronApplication, x: number, y: number): Promise<[number, number]> {
  return app.evaluate(({ BrowserWindow, screen }, p) => {
    const origin = BrowserWindow.getAllWindows()[0]!.getContentBounds()
    const pt = { x: Math.round(origin.x + p.x), y: Math.round(origin.y + p.y) }
    const on = screen.getAllDisplays().some(({ bounds: b }) => pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height)
    if (!on) throw new Error(`click point ${JSON.stringify(pt)} is off every display`)
    const out = process.platform === 'win32' ? screen.dipToScreenPoint(pt) : pt
    return [Math.round(out.x), Math.round(out.y)] as [number, number]
  }, { x, y })
}

/** A real click with `button` at window CSS point (`x`, `y`). */
async function clickAt(app: ElectronApplication, x: number, y: number, button: 'left' | 'right' = 'left'): Promise<void> {
  const [sx, sy] = await screenAt(app, x, y)
  await real.click(sx, sy, button)
}

/** A real click in the page's field: the page takes focus (the first click may only activate the window). */
async function focusPage(app: ElectronApplication, window: Page): Promise<void> {
  await expect(async () => {
    const clip = await clipRect(window)
    await clickAt(app, clip.x + 40, clip.y + 40)
    await expect.poll(() => window.evaluate(() => document.activeElement?.tagName), { timeout: 2_000 }).toBe('WEBVIEW')
  }).toPass({ timeout: WAIT_MS })
}

/** What `document.elementFromPoint` answers at points spread over the part of `surface` that lies over the page. */
async function stackingOver(surface: Locator): Promise<{ points: number; onSurface: number; onPage: number; samples: string[] }> {
  return surface.evaluate((el) => {
    const host = document.getElementById('erf-page-host')!
    const clip = host.querySelector('[data-tab-id]')!.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const left = Math.max(r.left, clip.left) + 2
    const right = Math.min(r.right, clip.right) - 2
    const top = Math.max(r.top, clip.top) + 2
    const bottom = Math.min(r.bottom, clip.bottom) - 2
    const out = { points: 0, onSurface: 0, onPage: 0, samples: [] as string[] }
    if (right <= left || bottom <= top) return out
    for (const fx of [0, 0.5, 1]) {
      for (const fy of [0, 0.5, 1]) {
        const x = left + (right - left) * fx
        const y = top + (bottom - top) * fy
        const hit = document.elementFromPoint(x, y)
        out.points += 1
        if (hit !== null && el.contains(hit)) out.onSurface += 1
        if (hit !== null && host.contains(hit)) out.onPage += 1
        out.samples.push(`(${Math.round(x)},${Math.round(y)}) ${hit === null ? 'null' : `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}`}`)
      }
    }
    return out
  })
}

const stillCount = (window: Page): Promise<number> => window.getByTestId(BROWSER_TEST_IDS.STILL).count()

/** Opens the page menu with a real right-click at (`x`, `y`), retrying while the click only focuses the page. */
async function openPageMenu(app: ElectronApplication, window: Page, x: number, y: number): Promise<Locator> {
  const menu = window.getByRole('menu', { name: 'Page actions' })
  await expect(async () => {
    if ((await menu.count()) === 0) await clickAt(app, x, y, 'right')
    await expect(menu).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: WAIT_MS })
  return menu
}

test.describe('A7 DOM surfaces over the <webview> page', { tag: '@engine:webview-only' }, () => {
  test('stacking: the find bar and the address suggestions paint above the page, and no still is taken', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    test.setTimeout(90_000)
    await needWebviewEngine(app, window)
    const tabId = await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // History, so the suggestions list is long enough to reach down over the page.
    for (let n = 1; n <= 8; n += 1) {
      const url = browserServers.sites.static.url(`/blank.html?n=${n}`)
      await browserTabs.navigate(tabId, url)
      await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
    }
    await inPage(app, FIELD_PAGE)

    // The find bar: Ctrl+F (Cmd+F on macOS) pressed in the page opens it over the page's top-right corner.
    await focusPage(app, window)
    await real.key('ctrl+f')
    // The bar itself (on this engine it is drawn in the portal, not inside its zero-height row).
    const find = window.getByRole('search', { name: 'Find in page' })
    await expect(find).toBeVisible({ timeout: WAIT_MS })
    // Its field takes focus as it opens (the portal frame is not hidden at mount).
    await expect(find.getByRole('searchbox', { name: 'Find in page' })).toBeFocused({ timeout: WAIT_MS })
    const findStack = await stackingOver(find)
    console.log(`[A7 stacking] find bar ${JSON.stringify(findStack)}`)
    expect(findStack.points, 'the find bar lies over the page').toBeGreaterThan(0)
    expect(findStack.onPage).toBe(0)
    expect(findStack.onSurface).toBe(findStack.points)
    expect(await stillCount(window)).toBe(0)
    await expect(pageClip(window)).toHaveAttribute('data-shown', 'true')
    await real.key('Escape')
    await expect(find).toBeHidden({ timeout: WAIT_MS })

    // The suggestions: the typed host lists the history rows under the address bar, down over the page.
    const address = window.getByRole('combobox', { name: 'Address and search' }).first()
    await address.evaluate((e) => (e as HTMLInputElement).focus())
    await address.fill('')
    await address.pressSequentially(new URL(browserServers.sites.static.url('/')).host)
    const list = window.getByRole('listbox', { name: 'Suggestions' })
    await expect(list).toBeVisible({ timeout: WAIT_MS })
    const listStack = await stackingOver(list)
    console.log(`[A7 stacking] suggestions ${JSON.stringify(listStack)}`)
    expect(listStack.points, 'the suggestions lie over the page').toBeGreaterThan(0)
    expect(listStack.onPage).toBe(0)
    expect(listStack.onSurface).toBe(listStack.points)
    expect(await stillCount(window)).toBe(0)
    await expect(pageClip(window)).toHaveAttribute('data-shown', 'true')
  })

  test('G-28: a page menu opened under the pointer drops a real click on an item for 500 ms, then runs it', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    test.setTimeout(90_000)
    await needWebviewEngine(app, window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await focusPage(app, window)
    const clip = await clipRect(window)
    const at = { x: clip.x + clip.width / 2, y: clip.y + clip.height / 3 }

    // When the menu appeared and when each press reached the window: a capture listener registered before
    // the menu's own guard, so it sees the press the guard then drops.
    const arm = (): Promise<unknown> =>
      window.evaluate(() => {
        const w = globalThis as unknown as { __a7: { shown: number | null; presses: number[] }; __a7Obs?: MutationObserver }
        w.__a7 = { shown: null, presses: [] }
        w.__a7Obs?.disconnect()
        w.__a7Obs = new MutationObserver(() => {
          if (w.__a7.shown === null && document.querySelector('[role="menu"][aria-label="Page actions"]') !== null) w.__a7.shown = performance.now()
        })
        w.__a7Obs.observe(document.body, { childList: true, subtree: true })
        if (!(w as unknown as { __a7Listen?: boolean }).__a7Listen) {
          ;(w as unknown as { __a7Listen?: boolean }).__a7Listen = true
          globalThis.addEventListener('pointerdown', () => w.__a7.presses.push(performance.now()), { capture: true })
        }
      })
    const timing = (): Promise<{ shown: number | null; presses: number[] }> => window.evaluate(() => (window as unknown as { __a7: { shown: number | null; presses: number[] } }).__a7)

    await inPage(app, 'window.__mark = 1; true')
    // A press inside the guard window is dropped: the menu stays open and the page is not reloaded. The click
    // is aimed the moment the menu is in the DOM; on a slow run it can land after 500 ms, so the try repeats.
    let pressAfterMs = -1
    await expect(async () => {
      await real.key('Escape')
      await expect(window.getByRole('menu', { name: 'Page actions' })).toHaveCount(0, { timeout: 2_000 })
      await arm()
      const menu = await openPageMenu(app, window, at.x, at.y)
      const reload = await rectOf(menu.getByRole('menuitem', { name: 'Reload' }))
      await clickAt(app, reload.x + reload.width / 2, reload.y + reload.height / 2)
      await expect.poll(async () => (await timing()).presses.length, { timeout: 2_000 }).toBeGreaterThan(0)
      const t = await timing()
      pressAfterMs = t.presses[t.presses.length - 1]! - (t.shown ?? Number.NaN)
      expect(pressAfterMs, 'the press landed inside the guard window').toBeLessThan(GUARD_MS)
    }).toPass({ timeout: 60_000 })
    const menu = window.getByRole('menu', { name: 'Page actions' })
    await expect(menu).toBeVisible()
    expect(await inPage(app, 'window.__mark')).toBe(1)
    console.log(`[A7 G-28] press ${Math.round(pressAfterMs)} ms after the menu showed: dropped`)
    expect(await stillCount(window)).toBe(0)

    // Past the guard window the same real click runs the item: the menu closes and the page reloads.
    await expect.poll(async () => (await window.evaluate(() => performance.now())) - ((await timing()).shown ?? 0), { timeout: WAIT_MS }).toBeGreaterThan(GUARD_MS)
    const reload = await rectOf(menu.getByRole('menuitem', { name: 'Reload' }))
    await clickAt(app, reload.x + reload.width / 2, reload.y + reload.height / 2)
    await expect(menu).toBeHidden({ timeout: WAIT_MS })
    await expect.poll(() => inPage(app, 'window.__mark === undefined && document.readyState'), { timeout: WAIT_MS }).toBe('complete')
  })

  test('a real click into the page closes an open DOM menu, and no still covers the page meanwhile', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(app, window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await focusPage(app, window)
    const clip = await clipRect(window)
    const aim = { x: clip.x + clip.width / 2, y: clip.y + clip.height / 3 }
    const menu = await openPageMenu(app, window, aim.x, aim.y)
    // The menu opens at the clicked point (Chromium reports a guest's point in the window already).
    const box = await rectOf(menu)
    console.log(`[A7 menu] right-click at ${Math.round(aim.x)},${Math.round(aim.y)}; menu at ${Math.round(box.x)},${Math.round(box.y)}`)
    expect(Math.abs(box.x - aim.x)).toBeLessThan(24)
    expect(Math.abs(box.y - aim.y)).toBeLessThan(24)
    const openedAt = await window.evaluate(() => performance.now())
    expect(await stillCount(window)).toBe(0)
    await expect(pageClip(window)).toHaveAttribute('data-shown', 'true')
    // Stacking of the menu itself: it is above the page where it crosses it.
    const menuStack = await stackingOver(menu)
    console.log(`[A7 stacking] page menu ${JSON.stringify(menuStack)}`)
    expect(menuStack.points, 'the menu lies over the page').toBeGreaterThan(0)
    expect(menuStack.onPage).toBe(0)
    expect(menuStack.onSurface).toBe(menuStack.points)
    // Past the guard window, so only the page click is under test.
    await expect.poll(async () => (await window.evaluate(() => performance.now())) - openedAt, { timeout: WAIT_MS }).toBeGreaterThan(GUARD_MS)
    await clickAt(app, clip.x + 40, clip.y + clip.height - 40)
    await expect(menu).toBeHidden({ timeout: WAIT_MS })
    await expect.poll(() => window.evaluate(() => document.activeElement?.tagName), { timeout: WAIT_MS }).toBe('WEBVIEW')
  })

  test('a splitter drag beside the page keeps the page shown and live: it follows the drag, with no still', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(app, window)
    await openPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const clip = await clipRect(window)
    // The tall sash nearest one of the page's sides.
    const sash = await window.evaluate((c) => {
      let best: { x: number; y: number; distance: number } | null = null
      for (const el of Array.from(document.querySelectorAll('.dv-sash'))) {
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height < 100) continue
        const centre = r.left + r.width / 2
        const distance = Math.min(Math.abs(centre - c.x), Math.abs(centre - (c.x + c.width)))
        if (best === null || distance < best.distance) best = { x: centre, y: r.top + r.height / 2, distance }
      }
      return best
    }, clip)
    expect(sash, 'a splitter beside the page').not.toBeNull()
    expect(sash!.distance).toBeLessThan(12)
    const before = clip.width
    const dx = Math.abs(sash!.x - clip.x) < 12 ? -60 : 60
    await window.mouse.move(sash!.x, sash!.y)
    await window.mouse.down()
    await window.mouse.move(sash!.x + dx, sash!.y, { steps: 10 })
    // Mid-drag: the page is shown, not covered by a picture, and has already followed the sash.
    await expect.poll(async () => (await clipRect(window)).width, { timeout: WAIT_MS }).not.toBe(before)
    await expect(pageClip(window)).toHaveAttribute('data-shown', 'true')
    expect(await stillCount(window)).toBe(0)
    const midWidth = (await clipRect(window)).width
    console.log(`[A7 sash] page width ${Math.round(before)} -> ${Math.round(midWidth)} mid-drag, shown, no still`)
    await window.mouse.up()
    await expect(pageClip(window)).toHaveAttribute('data-shown', 'true')
    expect(await stillCount(window)).toBe(0)
    // The page still runs: it answers script after the drag.
    expect(await inPage(app, 'document.getElementById("f") !== null')).toBe(true)
  })
})
