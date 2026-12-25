// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The four defects the in-app `<webview>` spike found, closed (engine plan A10, `PLAN.md` row A10, RG-10,
 * AC-14 of `docs/engine/plan/03-app-migration.md`):
 *
 * - **Touch leak**: touch is off on this engine at every device preset (A5), so a real click stays a mouse
 *   click in the page, and Erfana's own window never takes touch – before and after a click in the page, and
 *   back at Full width.
 * - **Misplaced right-click menu**: the page menu opens where the real right-click was, within 2 px, at Full
 *   width and at Phone (A7's `menuPointInWindow`).
 * - **Tab drag blocked**: pressing the page's tab and moving onto the page (dockview cancels the drag – Erfana
 *   turns its drag and drop off) left the page host marked "dragging" for good. A cancelled drag now ends at
 *   once, and an Erfana press ends with its release (`pageHostDrags.ts`); the page takes the next click.
 * - **G-27 stuck tree drag**: the release of a project-tree drag let go over a page went to the page, so the
 *   tree's drag stayed open with its picture on screen. Main now hands a release the page saw no press for
 *   back to the window (`strayRelease.ts`): the drag ends and the page gets no press.
 * - **`alert`/`confirm` returning at once**: they open a real box over Erfana's window (an X window, mapped
 *   and viewable, transient for it), the page's call waits while it is shown, and real keys answer it:
 *   Return is OK (`true`), Escape is Cancel (`false`). The spike's "returned at once, `confirm` → `false`"
 *   is what Playwright does when nobody listens for page dialogs: it dismisses them over CDP (measured in
 *   A9), so this spec listens and never answers – only the box does.
 *
 * On macOS the box is a sheet on Erfana's window (`sheet-begin`, then `sheet-end` once answered), an on-screen
 * window of Erfana's process with an area; a box with one button takes no Escape there, so the alert's OK is Return.
 *
 * On Windows the box is a new visible top-level window of Erfana's main process, owned by its window (GW_OWNER),
 * with an area; a real click on its title bar brings it to the front (Windows gives the foreground to no background
 * process, so the input helper cannot), then Return is OK and Escape is Cancel – and Escape closes the one-button
 * alert too (measured).
 *
 * Real OS input at screen points (window origin from `getContentBounds`), as in `browser-webview-overlays.e2e.ts` –
 * one per-OS switch (`real`): `xdotool` on the worker's own X display on Linux, HID-level `CGEvent`s on macOS
 * (`e2e/utils/macosRealInput.ts`, in the Tart e2e VM, with the exclusive OS-focus lock, the window on the work
 * area and the pointer parked off it), user32 `SendInput` on Windows (`e2e/utils/windowsRealInput.ts`, physical
 * pixels from `screen.dipToScreenPoint`, with the OS-focus lock and the window on the work area). Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { deviceState, type DevicePreset } from './pages/browser-device.page'
import type { BrowserTabPage } from './pages/browser-tab.page'
import { MacosRealInput } from './utils/macosRealInput'
import { WindowsRealInput, type TopLevelWindow } from './utils/windowsRealInput'

const WAIT_MS = 15_000
/** The page menu's top-left may be this far from the real right-click (AC-14). */
const MENU_TOLERANCE_PX = 2

// macOS and Windows real input goes to the OS foreground window: no other e2e app may run, show or focus a window meanwhile.
test.use({ needsOsFocus: process.platform === 'darwin' || process.platform === 'win32' })

/** The platforms with a real-input path in this spec. */
const REAL_INPUT_PLATFORMS: readonly NodeJS.Platform[] = ['linux', 'darwin', 'win32']

interface Point {
  x: number
  y: number
}
interface Rect extends Point {
  width: number
  height: number
}

let display = ''
const xdo = (...args: string[]): string => execFileSync('xdotool', args, { env: { ...process.env, DISPLAY: display }, timeout: 30_000 }).toString()
const x11 = (tool: 'xwininfo' | 'xprop', ...args: string[]): string => execFileSync(tool, args, { env: { ...process.env, DISPLAY: display }, timeout: 30_000 }).toString()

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
 * Real OS input at screen points – the one per-OS switch: xdotool on Linux, CGEvent on macOS, SendInput on Windows.
 * Key names as xdotool spells them.
 */
const real = {
  key: async (name: string): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).key(name)
    if (process.platform === 'darwin') return onMacos().key(name)
    xdo('key', name)
  },
  click: async (p: Point, button: 'left' | 'right' = 'left'): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).click(p.x, p.y, { right: button === 'right' })
    if (process.platform === 'darwin') return button === 'left' ? onMacos().click(p.x, p.y) : onMacos().rightClick(p.x, p.y)
    xdo('mousemove', String(p.x), String(p.y), 'click', button === 'left' ? '1' : '3')
  },
  press: async (p: Point): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).down(p.x, p.y)
    if (process.platform === 'darwin') return onMacos().press(p.x, p.y)
    xdo('mousemove', String(p.x), String(p.y))
    xdo('mousedown', '1')
  },
  dragTo: async (p: Point): Promise<void> => {
    if (process.platform === 'win32') return (await onWindows()).move(p.x, p.y)
    if (process.platform === 'darwin') return onMacos().dragTo(p.x, p.y)
    xdo('mousemove', String(p.x), String(p.y))
  },
  release: async (p: Point): Promise<void> => {
    if (process.platform === 'win32') {
      const input = await onWindows()
      await input.move(p.x, p.y)
      return input.up()
    }
    if (process.platform === 'darwin') return onMacos().release(p.x, p.y)
    xdo('mousemove', String(p.x), String(p.y))
    xdo('mouseup', '1')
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
 * Fail on the own-engine lane instead of skipping (a skip would count as a pass there); bounded exec; per-OS
 * setup before the first real input: the X display on Linux; on macOS the window on the work area (the fixture
 * moves it partly off the screen) and the pointer off it; on Windows the window on the work area (Windows cascades
 * each new window to the right, and one that runs off the screen takes clicks at the screen's edge – A7).
 */
async function prepare(app: ElectronApplication, window: Page): Promise<void> {
  test.skip(!REAL_INPUT_PLATFORMS.includes(process.platform), 'real OS input: xdotool on Linux, CGEvent on macOS, SendInput on Windows')
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
  console.log(`[A10 engine] ${process.platform} Electron ${await app.evaluate(() => process.versions.electron)}`)
  await installBoundedExec(app)
  if (process.platform === 'linux') {
    display = await app.evaluate(() => process.env.DISPLAY ?? '')
    expect(display).toMatch(/^:\d+/)
    return
  }
  await app.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea
    const win = BrowserWindow.getAllWindows()[0]!
    const { width, height } = win.getBounds()
    win.setBounds({ x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  })
  if (process.platform === 'darwin') await parkPointerOffWindow(app)
}

/**
 * The screen point of window CSS point `p` (window zoom 1), in physical pixels on Windows; a point off every display
 * throws (it would be clamped to an edge).
 */
async function onScreen(app: ElectronApplication, p: Point): Promise<Point> {
  return app.evaluate(({ BrowserWindow, screen }, q) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const origin = win.getContentBounds()
    const zoom = win.webContents.getZoomFactor()
    const pt = { x: Math.round(origin.x + q.x * zoom), y: Math.round(origin.y + q.y * zoom) }
    const on = screen.getAllDisplays().some(({ bounds: b }) => pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height)
    if (!on) throw new Error(`point ${JSON.stringify(pt)} is off every display`)
    if (process.platform !== 'win32') return pt
    const physical = screen.dipToScreenPoint(pt)
    return { x: Math.round(physical.x), y: Math.round(physical.y) }
  }, p)
}

const click = async (app: ElectronApplication, p: Point, button: 'left' | 'right' = 'left'): Promise<void> => real.click(await onScreen(app, p), button)

/** A real press at `from`, moved in steps to `to`, released there; `started` is awaited once the press has moved a little. */
async function drag(app: ElectronApplication, from: Point, to: Point, started: () => Promise<void> = async () => undefined): Promise<void> {
  const at = (i: number): Point => ({ x: from.x + ((to.x - from.x) * i) / 20, y: from.y + ((to.y - from.y) * i) / 20 })
  await real.press(await onScreen(app, from))
  for (let i = 1; i <= 3; i += 1) await real.dragTo(await onScreen(app, at(i)))
  await started()
  for (let i = 4; i <= 20; i += 1) await real.dragTo(await onScreen(app, at(i)))
  const end = await onScreen(app, { x: to.x + 3, y: to.y + 3 })
  await real.dragTo(end)
  await real.release(end)
}

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Main's bounded run of `code` in the (only) page. */
const inPage = <T>(app: ElectronApplication, code: string): Promise<T> =>
  app.evaluate(async ({ webContents }, { c, cap }) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    if (wc === undefined) throw new Error('no page')
    return exec(wc, c, cap, 'A10 page')
  }, { c: code, cap: EXEC_ACTION_CAP_MS }) as Promise<T>

const pageElement = (window: Page): Locator => window.locator('#erf-page-host [data-shown="true"] webview')
const rectOf = (target: Locator): Promise<Rect> => target.evaluate((e) => e.getBoundingClientRect().toJSON() as Rect)
const centre = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

/** Open one browser tab on `/blank.html`; its tab id. */
async function openPage(window: Page, browserTabs: BrowserTabPage, url: string): Promise<string> {
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect(window.locator('#erf-page-host [data-tab-id]')).toHaveCount(1, { timeout: WAIT_MS })
  const tabId = (await window.locator('#erf-page-host [data-tab-id]').getAttribute('data-tab-id')) ?? ''
  await browserTabs.navigate(tabId, url)
  await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  await expect(pageElement(window)).toHaveCount(1, { timeout: WAIT_MS })
  return tabId
}

/** Record the pointer and touch events the page and the window see; `take*` returns and clears them. */
const RECORD = `(() => {
  window.__a10 = []
  for (const t of ['pointerdown', 'touchstart']) addEventListener(t, (e) => window.__a10.push(t + ':' + (e.pointerType ?? '')), true)
  return true
})()`
const takePage = (app: ElectronApplication): Promise<string[]> => inPage<string[]>(app, '(() => { const r = window.__a10 ?? []; window.__a10 = []; return r })()')
const takeWindow = (window: Page): Promise<string[]> => window.evaluate(() => { const w = window as unknown as { __a10?: string[] }; const r = w.__a10 ?? []; w.__a10 = []; return r })
const touchFacts = "({ points: navigator.maxTouchPoints, ontouchstart: 'ontouchstart' in window, coarse: matchMedia('(any-pointer: coarse)').matches })"
const NO_TOUCH = { points: 0, ontouchstart: false, coarse: false }
const TOUCH = { points: 1, ontouchstart: true, coarse: true }

/** A real click on the page: the page records a press (the first click may only focus it). */
async function clickPage(app: ElectronApplication, window: Page): Promise<string[]> {
  let seen: string[] = []
  await expect(async () => {
    await click(app, centre(await rectOf(pageElement(window))))
    await expect.poll(async () => (seen = [...seen, ...(await takePage(app))]).length, { timeout: 2_000 }).toBeGreaterThan(0)
  }).toPass({ timeout: WAIT_MS })
  return seen
}

/**
 * Wait until the window has drawn the page at its new place, as a reader sees it before they can click: the page's
 * colour inside its box, and no longer to the left of it. Right after a preset change the DOM already has the new box
 * while the screen may still show the old one; on a CI runner a right-click then opened its menu 123 px off, the
 * distance between the two boxes. It only looks: the test's right-click stays the first input after the change.
 */
async function waitForPageDrawn(app: ElectronApplication, window: Page): Promise<void> {
  await inPage(app, "document.documentElement.style.background = 'rgb(0, 160, 0)'; true")
  const page = await rectOf(pageElement(window))
  const isPage = async (x: number): Promise<boolean> => {
    const [r = 0, g = 0, b = 0] = await sharp(await window.screenshot({ scale: 'css' }))
      .extract({ left: Math.round(x), top: Math.round(page.y + page.height / 2), width: 1, height: 1 })
      .removeAlpha().raw().toBuffer()
    return g > 120 && r < 60 && b < 60
  }
  await expect
    .poll(async () => ({ inside: await isPage(page.x + page.width / 2), left: await isPage(page.x - 20) }), { timeout: WAIT_MS, message: 'the page is drawn at its new place' })
    .toEqual({ inside: true, left: false })
}

/**
 * The dialog check on Windows: the box is a new visible top-level window of Erfana's main process, owned by its
 * window (GW_OWNER) and with an area; the page waits while it is shown; real keys answer it once a real click on
 * its title bar has brought it to the front.
 */
async function dialogsOnWindows(app: ElectronApplication): Promise<void> {
  type Result = { result?: unknown }
  const input = await onWindows()
  const pid = await app.evaluate(() => process.pid)
  const own = await app.evaluate(({ BrowserWindow }) => Number(BrowserWindow.getAllWindows()[0]!.getNativeWindowHandle().readBigUInt64LE(0)))
  const before = (await input.windows(pid)).map((w) => w.hwnd)
  expect(before, 'Erfana\'s window is shown').toContain(own)
  const result = (): Promise<unknown> => app.evaluate(() => (globalThis as unknown as Result).result ?? null)
  for (const [code, key, want] of [
    [`String(confirm('A10 confirm OK'))`, 'Return', 'true'],
    [`String(confirm('A10 confirm Cancel'))`, 'Escape', 'false'],
    [`alert('A10 alert'); 'alert returned'`, 'Escape', 'alert returned']
  ] as const) {
    await app.evaluate(({ webContents }, { c, cap }) => {
      const g = globalThis as unknown as BoundedExecGlobal & Result
      delete g.result
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
      void g.__erfanaE2eExec(wc, c, cap, 'A10 dialog').then((v: unknown) => (g.result = v), (e: unknown) => (g.result = `rejected ${String(e)}`))
    }, { c: code, cap: EXEC_ACTION_CAP_MS + 4 * WAIT_MS })
    let box: TopLevelWindow | undefined
    await expect.poll(async () => (box = (await input.windows(pid)).find((w) => !before.includes(w.hwnd)))?.hwnd ?? 0, { timeout: WAIT_MS, message: `a box for ${code}` }).not.toBe(0)
    const shown = box!
    expect(shown.owner, `${code}: the box belongs to Erfana's window`).toBe(own)
    expect(shown.width * shown.height, `${code}: the box has an area`).toBeGreaterThan(0)
    // The page still waits.
    expect(await result(), `${code} returned while its box was shown`).toBeNull()
    await app.evaluate(() => new Promise<void>((resolve) => setImmediate(resolve)))
    expect(await result(), `${code} returned while its box was shown`).toBeNull()
    console.log(`[A10 dialog] win32 ${code}: box ${shown.hwnd} ${shown.width}×${shown.height} owned by ${shown.owner}, waiting; ${key}`)
    const inFront = async (): Promise<boolean> => (await input.windows(pid)).some((w) => w.hwnd === shown.hwnd && w.front)
    await expect(async () => {
      if (!(await inFront())) await input.click(shown.x + Math.round(shown.width / 2), shown.y + 12)
      expect(await inFront()).toBe(true)
    }, 'the box in front').toPass({ timeout: WAIT_MS })
    await real.key(key)
    await expect.poll(result, { timeout: WAIT_MS, message: `${code} answered by ${key}` }).toBe(want)
    await expect.poll(async () => (await input.windows(pid)).some((w) => w.hwnd === shown.hwnd), { timeout: WAIT_MS, message: 'the box closed' }).toBe(false)
  }
}

test.describe('A10 spike defects on the <webview> engine', () => {
  // The engine keeps a window's zoom in the worker's user-data folder, so the next test would start zoomed.
  test.afterEach(async ({ appWithTestProject: app }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.setZoomLevel(0))
  })

  test('touch: at every device preset a real click in the page is a tap, and Erfana\'s own window takes no touch – its clicks stay mouse clicks', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    const tabId = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await window.evaluate(RECORD)
    const address = window.getByRole('combobox', { name: 'Address and search' }).first()
    for (const preset of ['phone', 'tablet', 'phoneLandscape', 'tabletLandscape', 'full'] as Array<DevicePreset | 'full'>) {
      await browserTabs.choosePreset(tabId, preset)
      await expect.poll(async () => { const s = await deviceState(app, tabId); return s.applied === preset && s.pending === null }, { timeout: WAIT_MS, message: `${preset} applied` }).toBe(true)
      await expect.poll(() => inPage(app, 'document.readyState'), { timeout: WAIT_MS }).toBe('complete')
      await inPage(app, RECORD)
      await takeWindow(window)
      // Erfana's window, the page, then Erfana's window again: a leak would show after the page's click.
      await click(app, centre(await rectOf(address)))
      await expect.poll(() => window.evaluate(() => (window as unknown as { __a10: string[] }).__a10.length), { timeout: WAIT_MS }).toBeGreaterThan(0)
      const page = await clickPage(app, window)
      await click(app, centre(await rectOf(address)))
      await expect.poll(() => window.evaluate(() => (window as unknown as { __a10: string[] }).__a10.length), { timeout: WAIT_MS }).toBeGreaterThan(1)
      const own = await takeWindow(window)
      console.log(`[A10 touch] ${preset}: page ${JSON.stringify(page)}, window ${JSON.stringify(own)}`)
      const wanted = preset === 'full' ? ['pointerdown:mouse'] : ['pointerdown:touch', 'touchstart:']
      expect([...new Set(page)], `${preset}: page events`).toEqual(wanted)
      expect(own.every((e) => e === 'pointerdown:mouse'), `${preset}: Erfana's window events ${JSON.stringify(own)}`).toBe(true)
      expect(await inPage(app, touchFacts), `${preset}: the page`).toEqual(preset === 'full' ? NO_TOUCH : TOUCH)
      expect(await window.evaluate(touchFacts), `${preset}: Erfana's window`).toEqual(NO_TOUCH)
    }
  })

  test(`right-click menu: it opens where the real right-click was, within ${MENU_TOLERANCE_PX} px, at Full width and at Phone`, async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    const tabId = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const menu = window.getByRole('menu', { name: 'Page actions' })
    for (const preset of ['full', 'phone'] as const) {
      if (preset === 'phone') {
        await browserTabs.choosePreset(tabId, preset)
        await expect.poll(async () => { const s = await deviceState(app, tabId); return s.applied === preset && s.pending === null }, { timeout: WAIT_MS }).toBe(true)
        await expect.poll(() => inPage(app, 'document.readyState'), { timeout: WAIT_MS }).toBe('complete')
        await waitForPageDrawn(app, window)
      }
      const page = await rectOf(pageElement(window))
      for (const [fx, fy] of [[0.2, 0.2], [0.45, 0.45], [0.3, 0.65]] as const) {
        const at = { x: Math.round(page.x + page.width * fx), y: Math.round(page.y + page.height * fy) }
        // Points with room for the whole menu: one that would leave the window is pulled back inside it (`placeMenu`), on purpose. The
        // first right-click may only focus the page.
        await expect(async () => {
          if ((await menu.count()) === 0) await click(app, at, 'right')
          await expect(menu).toBeVisible({ timeout: 2_000 })
        }).toPass({ timeout: WAIT_MS })
        const box = await rectOf(menu)
        console.log(`[A10 menu] ${preset}: right-click at ${at.x},${at.y}; menu at ${box.x},${box.y}`)
        expect(Math.abs(box.x - at.x), `${preset}: menu x ${box.x} for a click at ${at.x}`).toBeLessThanOrEqual(MENU_TOLERANCE_PX)
        expect(Math.abs(box.y - at.y), `${preset}: menu y ${box.y} for a click at ${at.y}`).toBeLessThanOrEqual(MENU_TOLERANCE_PX)
        await real.key('Escape')
        await expect(menu).toHaveCount(0, { timeout: WAIT_MS })
      }
    }
  })

  test(`Erfana zoomed: the right-click menu opens where the click was, and a tree drag let go over the page ends there`, async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // One step of View > Zoom In.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomLevel(1))
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => Math.round(BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor() * 10)), { timeout: WAIT_MS }).toBe(12)
    await inPage(app, RECORD)
    await clickPage(app, window)

    const menu = window.getByRole('menu', { name: 'Page actions' })
    const page = await rectOf(pageElement(window))
    const at = { x: Math.round(page.x + page.width * 0.3), y: Math.round(page.y + page.height * 0.3) }
    await expect(async () => {
      if ((await menu.count()) === 0) await click(app, at, 'right')
      await expect(menu).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: WAIT_MS })
    const box = await rectOf(menu)
    console.log(`[A10 zoom] right-click at ${at.x},${at.y}; menu at ${box.x},${box.y}`)
    expect.soft(Math.abs(box.x - at.x), `menu x ${box.x} for a click at ${at.x}`).toBeLessThanOrEqual(MENU_TOLERANCE_PX)
    expect.soft(Math.abs(box.y - at.y), `menu y ${box.y} for a click at ${at.y}`).toBeLessThanOrEqual(MENU_TOLERANCE_PX)
    await real.key('Escape')
    await expect(menu).toHaveCount(0, { timeout: WAIT_MS })

    // Main hands the release to the window (`strayRelease.ts`): at the point where the pointer let go.
    await window.evaluate(() => {
      const w = globalThis as unknown as { __a10Up: { x: number; y: number }[] }
      w.__a10Up = []
      globalThis.addEventListener('pointerup', (e) => w.__a10Up.push({ x: (e as PointerEvent).clientX, y: (e as PointerEvent).clientY }), { capture: true })
    })
    const item = window.locator('[role="treeitem"][data-path]').first()
    const dragged = window.locator('[data-dragging="true"]:not(#erf-page-host)')
    const to = centre(await rectOf(pageElement(window)))
    await drag(app, centre(await rectOf(item)), to, async () => {
      await expect(dragged).not.toHaveCount(0, { timeout: WAIT_MS })
    })
    await expect(dragged, 'the tree drag ended').toHaveCount(0, { timeout: WAIT_MS })
    const ups = await window.evaluate(() => (globalThis as unknown as { __a10Up: { x: number; y: number }[] }).__a10Up)
    console.log(`[A10 zoom] let go at ${to.x + 3},${to.y + 3}; the window saw ${JSON.stringify(ups)}`)
    expect(ups).toHaveLength(1)
    expect.soft(Math.abs(ups[0]!.x - (to.x + 3)), 'release x').toBeLessThanOrEqual(MENU_TOLERANCE_PX)
    expect.soft(Math.abs(ups[0]!.y - (to.y + 3)), 'release y').toBeLessThanOrEqual(MENU_TOLERANCE_PX)
  })

  test('tab drag: pressing the page\'s own tab and moving onto the page leaves it live – the next click is the page\'s', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // Only the active editor tab is shown, so the tab dragged over a shown page is the page's own (pressing another tab would hide it).
    const ownTab = window.locator('.dv-tab.dv-active-tab', { hasText: 'Blank page fixture' })
    await expect(ownTab).toBeVisible({ timeout: WAIT_MS })
    await inPage(app, RECORD)
    const host = window.locator('#erf-page-host')
    const page = await rectOf(pageElement(window))
    // At a hand's pace: the window has seen the press before the pointer reaches the page.
    await drag(app, centre(await rectOf(ownTab)), { x: page.x + page.width * 0.6, y: page.y + page.height / 2 }, async () => {
      await expect(host).toHaveAttribute('data-dragging', 'true', { timeout: WAIT_MS })
      await window.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    })
    // The press ended with its release over the page: the page is shown and takes the pointer again.
    await expect(host).toHaveAttribute('data-dragging', 'false', { timeout: WAIT_MS })
    await expect(pageElement(window)).toHaveCount(1)
    expect(await takePage(app), 'the page took no press from the drag').toEqual([])
    const pressed = await clickPage(app, window)
    console.log(`[A10 tab drag] the page after the drag: ${JSON.stringify(pressed)}`)
    expect(pressed).toContain('pointerdown:mouse')
    await expect(host).toHaveAttribute('data-dragging', 'false')
  })

  test('G-27 tree drag: a project-tree drag released on a page ends – the tree sees the release, no picture stays, the page stays live', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    const url = browserServers.sites.static.url('/blank.html')
    await openPage(window, browserTabs, url)
    await inPage(app, RECORD)
    const item = window.locator('[role="treeitem"][data-path]').first()
    await expect(item).toBeVisible({ timeout: WAIT_MS })
    // The tree marks the dragged row: proof the drag started, and its end.
    const dragged = window.locator('[data-dragging="true"]:not(#erf-page-host)')
    await drag(app, centre(await rectOf(item)), centre(await rectOf(pageElement(window))), async () => {
      await expect(dragged).not.toHaveCount(0, { timeout: WAIT_MS })
    })
    await expect(dragged, 'the tree drag ended').toHaveCount(0, { timeout: WAIT_MS })
    await expect(window.locator('#erf-page-host')).toHaveAttribute('data-dragging', 'false')
    expect(await takePage(app), 'the page took no press').toEqual([])
    expect(await clickPage(app, window)).toContain('pointerdown:mouse')
    expect(await inPage(app, 'location.href')).toBe(url)
  })

  test('alert and confirm: a real box over Erfana\'s window, the page waits while it is shown, and real keys answer it', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await prepare(app, window)
    await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // Playwright dismisses every page dialog over CDP unless someone listens (A9): listen, never answer.
    app.context().on('dialog', () => undefined)
    if (process.platform === 'win32') return dialogsOnWindows(app)
    const pid = await app.evaluate(() => process.pid)
    // The process's shown windows: X window ids on Linux, CG window numbers on macOS.
    const visible = (): string[] => {
      if (process.platform === 'darwin') return onMacos().windows(pid).filter((w) => w.width * w.height > 0).map((w) => String(w.number))
      try {
        return xdo('search', '--onlyvisible', '--pid', String(pid)).split('\n').filter(Boolean)
      } catch {
        return [] // xdotool search exits 1 when it finds nothing
      }
    }
    const before = visible()
    let xid = 0
    if (process.platform === 'linux') {
      xid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getNativeWindowHandle().readUInt32LE(0))
      expect(before).toContain(String(xid))
    } else {
      // Erfana's window is one of them, at its own bounds; count the sheets the OS attaches to it.
      const own = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]!
        const g = globalThis as unknown as { a10Sheets?: string[] }
        g.a10Sheets = []
        win.on('sheet-begin', () => g.a10Sheets!.push('begin'))
        win.on('sheet-end', () => g.a10Sheets!.push('end'))
        return win.getBounds()
      })
      expect(onMacos().windows(pid).some((w) => w.x === own.x && w.y === own.y && w.width === own.width && w.height === own.height), 'Erfana\'s window is on screen').toBe(true)
    }
    const sheets = (): Promise<string[]> => app.evaluate(() => [...((globalThis as unknown as { a10Sheets?: string[] }).a10Sheets ?? [])])
    type Result = { result?: unknown }
    const result = (): Promise<unknown> => app.evaluate(() => (globalThis as unknown as Result).result ?? null)
    for (const [code, key, want] of [
      [`String(confirm('A10 confirm OK'))`, 'Return', 'true'],
      [`String(confirm('A10 confirm Cancel'))`, 'Escape', 'false'],
      // macOS: a box with one button takes no Escape (measured: the alert stayed open 15 s), so OK is Return there.
      [`alert('A10 alert'); 'alert returned'`, process.platform === 'darwin' ? 'Return' : 'Escape', 'alert returned']
    ] as const) {
      await app.evaluate(({ webContents }, { c, cap }) => {
        const g = globalThis as unknown as BoundedExecGlobal & Result
        delete g.result
        const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
        void g.__erfanaE2eExec(wc, c, cap, 'A10 dialog').then((v: unknown) => (g.result = v), (e: unknown) => (g.result = `rejected ${String(e)}`))
      }, { c: code, cap: EXEC_ACTION_CAP_MS + 4 * WAIT_MS })
      let box = ''
      await expect.poll(() => (box = visible().find((w) => !before.includes(w)) ?? ''), { timeout: WAIT_MS, message: `a box for ${code}` }).not.toBe('')
      let size = ''
      if (process.platform === 'linux') {
        // Shown: mapped and viewable, with an area, transient for Erfana's window.
        const info = x11('xwininfo', '-id', box)
        expect(info, `${code}: the box is viewable`).toMatch(/Map State: IsViewable/)
        const m = /Width: (\d+)[\s\S]*Height: (\d+)/.exec(info)
        expect(Number(m?.[1]) * Number(m?.[2]), `${code}: the box has an area`).toBeGreaterThan(0)
        expect(x11('xprop', '-id', box, 'WM_TRANSIENT_FOR'), `${code}: the box belongs to Erfana's window`).toContain(`0x${xid.toString(16)}`)
        size = `${m?.[1]}×${m?.[2]}`
      } else {
        // Shown: an on-screen window of Erfana's process with an area; what kind is measured (sheet or a window of its own).
        const w = onMacos().windows(pid).find((v) => String(v.number) === box)
        expect(w, `${code}: the box is on screen`).toBeDefined()
        const own = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds())
        // A sheet on Erfana's window (measured: it is one, not a window of its own).
        expect((await sheets()).at(-1), `${code}: the box is a sheet on Erfana's window`).toBe('begin')
        size = `${w!.width}×${w!.height} at ${w!.x},${w!.y} layer ${w!.layer}; Erfana's window ${own.width}×${own.height} at ${own.x},${own.y}; sheet events ${JSON.stringify(await sheets())}`
      }
      // The page still waits.
      expect(await result(), `${code} returned while its box was shown`).toBeNull()
      await app.evaluate(() => new Promise<void>((resolve) => setImmediate(resolve)))
      expect(await result(), `${code} returned while its box was shown`).toBeNull()
      console.log(`[A10 dialog] ${process.platform} ${code}: box ${box} ${size}, waiting; ${key}`)
      if (process.platform === 'linux') xdo('windowactivate', '--sync', box)
      await real.key(key)
      await expect.poll(result, { timeout: WAIT_MS, message: `${code} answered by ${key}` }).toBe(want)
      await expect.poll(() => visible().includes(box), { timeout: WAIT_MS, message: 'the box closed' }).toBe(false)
      if (process.platform === 'darwin') await expect.poll(async () => (await sheets()).at(-1), { timeout: WAIT_MS, message: 'the sheet ended' }).toBe('end')
    }
  })
})
