// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's outlines drawn by Chromium (engine plan A6, `src/main/services/browser/pick/pickEngineOutline.ts`;
 * G-24 on the real engine, `docs/engine/plan/04-security.md` § 4.7).
 *
 * The hover and the selected element's line are the
 * engine's persistent outlines:
 * - the engine paints them: they are in the page's own `capturePage` image, where Erfana's band never is;
 * - nothing is added to the page – a MutationObserver installed before Select mode sees no record, and the
 *   document element keeps its children;
 * - a capture hides them for its picture; under the open menu the page draws the element's line again, so it scrolls
 *   with the page and the menu paints over it, while Erfana's band – a window above both – draws none;
 * - Select mode's end clears them.
 *
 * The last test runs on Linux only, with real X input (`xdotool`) so the pointer reaches the guest as a user's does – the
 * coordinate path of a guest's mouse events. The wheel tests run twice: with a real wheel on macOS, and on every platform
 * with a wheel main sends into the page (`sendInputEvent`), which the engine scrolls by as by a real one – so CI, on
 * Linux, checks them too. Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { mainHook } from './pages/browser-pick.page'
import { MacosRealInput } from './utils/macosRealInput'
import { ACTION_BUBBLE_SIZE_PX } from '../src/shared/comments/overlayCore/actionBubble'

/** `--color-brand-violet-active`, the outline's line. */
const LINE: readonly [number, number, number] = [0x76, 0x80, 0xff]
const TOLERANCE = 48

/** Two white boxes on a white page; an observer counts every change to the document from here on. */
const TARGET_PAGE = `(() => {
  document.documentElement.style.background = '#fff'
  document.body.style.cssText = 'margin:0;background:#fff'
  document.body.innerHTML = '<div id="t" style="position:absolute;left:300px;top:200px;width:160px;height:60px;background:#fff"></div>'
    + '<div id="u" style="position:absolute;left:300px;top:360px;width:160px;height:60px;background:#fff"></div>'
  window.__a6Records = 0
  window.__a6Children = document.documentElement.childElementCount
  new MutationObserver((records) => { window.__a6Records += records.length }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  return true
})()`
const T = { x: 300, y: 200, width: 160, height: 60 }
const U = { x: 300, y: 360, width: 160, height: 60 }
/** A pixel of the 2 DIP line just outside a box's left edge, at its middle (page CSS px, zoom 100 %). */
const onLine = (box: typeof T): [number, number] => [box.x - 1, box.y + box.height / 2]

interface EngineOutlineRead {
  support: 'present' | 'missing' | 'unknown' | null
  hover: { node: { backendNodeId: number } } | null
  selected: { node: { backendNodeId: number } } | null
  hidden: boolean
}

const near = (rgb: readonly number[], want: readonly number[]): boolean => rgb.every((c, i) => Math.abs(c - want[i]) <= TOLERANCE)

/** Run `code` in the page (main world), bounded; page `contentsId`. */
async function pageExec<T>(app: ElectronApplication, contentsId: number, code: string): Promise<T> {
  await installBoundedExec(app)
  return app.evaluate(
    async ({ webContents }, { id, c, cap }) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const wc = webContents.fromId(id)
      if (wc === undefined || wc === null) throw new Error('The page is gone')
      return exec(wc, c, cap, 'A6 page probe')
    },
    { id: contentsId, c: code, cap: EXEC_ACTION_CAP_MS }
  ) as Promise<T>
}

/** The page's own picture now (`capturePage`: what the page's process drew), as an RGB reader in page CSS px at zoom 100 %. */
async function pagePixel(app: ElectronApplication, contentsId: number, x: number, y: number): Promise<number[]> {
  return app.evaluate(
    async ({ webContents }, { id, px, py }) => {
      const wc = webContents.fromId(id)
      if (wc === undefined || wc === null) throw new Error('The page is gone')
      const image = await wc.capturePage()
      const bitmap = image.toBitmap()
      const size = image.getSize()
      // The bitmap's own scale (Electron 46 gives getSize() in DIP).
      const scale = Math.sqrt(bitmap.length / 4 / (size.width * size.height))
      const width = Math.round(size.width * scale)
      const i = (Math.round(py * scale) * width + Math.round(px * scale)) * 4
      return [bitmap[i + 2], bitmap[i + 1], bitmap[i]]
    },
    { id: contentsId, px: x, py: y }
  )
}

const engineOutline = (app: ElectronApplication, tabId: string): Promise<EngineOutlineRead | null> => mainHook(app, 'pick', 'engineOutline', tabId)

/** Whether the page's picture shows the outline's line at `at`, polled until `want`. */
async function expectLine(app: ElectronApplication, contentsId: number, at: [number, number], want: boolean, message: string): Promise<void> {
  await expect.poll(async () => near(await pagePixel(app, contentsId, at[0], at[1]), LINE), { timeout: PICK_WAIT_MS, message }).toBe(want)
}

/** The page's top edge of a box's line, in page CSS px, from its picture; -1 while none shows. */
async function lineTop(app: ElectronApplication, contentsId: number, x: number): Promise<number> {
  return app.evaluate(
    async ({ webContents }, { id, px, line, tolerance }) => {
      const image = await webContents.fromId(id)!.capturePage()
      const bitmap = image.toBitmap()
      const size = image.getSize()
      const scale = Math.sqrt(bitmap.length / 4 / (size.width * size.height))
      const width = Math.round(size.width * scale)
      for (let y = 0; y < size.height; y += 1) {
        const i = (Math.round(y * scale) * width + Math.round(px * scale)) * 4
        if (line.every((c, n) => Math.abs(c - bitmap[i + 2 - n]) <= tolerance)) return y
      }
      return -1
    },
    { id: contentsId, px: x, line: [...LINE], tolerance: TOLERANCE }
  )
}

type Wheel = 'real' | 'sent'
const WHEELS: readonly Wheel[] = ['real', 'sent']

/** Turn the wheel over page point (`x`, `y`): the page moves down by `px` (up when negative), at once – no notch, no animation. */
async function turnWheel(wheel: Wheel, flow: PickFlow, x: number, y: number, px: number): Promise<void> {
  if (wheel === 'real') return MacosRealInput.start().scroll(...(await screenOf(flow.app, flow.window, x, y)), px)
  await flow.input([{ type: 'mouseWheel', x, y, deltaX: 0, deltaY: -px, hasPreciseScrollingDeltas: true, canScroll: true }])
}

test.use({ needsOsFocus: true })

test.describe('A6: Select mode outlines drawn by the engine', () => {
  test('hover and selected outlines are Chromium’s, nothing enters the page, a capture hides them, the end clears them', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserServers
  }) => {
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    expect(await pageExec<number>(app, contentsId, 'innerWidth')).toBeGreaterThan(T.x + T.width)
    const read = (): Promise<EngineOutlineRead | null> => engineOutline(app, tabId)

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.hover('#t', 'div#t')
    await expect.poll(async () => (await read())?.support, { timeout: PICK_WAIT_MS }).toBe('present')
    const band = await mainHook<{ strips: Array<{ tone: string }> } | null>(app, 'pick', 'band', tabId)
    await expect.poll(async () => (await read())?.hover !== null).toBe(true)
    // Painted by the page's own process: in its capturePage image. The band draws no hover.
    await expectLine(app, contentsId, onLine(T), true, 'the hover outline is in the page’s picture')
    expect(band?.strips.some((s) => s.tone === 'fill') ?? false).toBe(false)

    const { selected } = await flow.selectByClick('#t', 'div#t', { open: false })
    await expect.poll(async () => (await read())?.selected !== null).toBe(true)
    // D9 holds the page once the selection is drawn: the outline must be on screen by then.
    await expect.poll(async () => (await flow.state()).held, { timeout: PICK_WAIT_MS, message: 'the page is held for its selection' }).toBe(true)
    await expectLine(app, contentsId, onLine(T), true, 'the selected outline is in the page’s picture')
    // A hover while the page is held for the selection.
    await flow.hoverBox(U, 'div#u')
    await expect.poll(async () => (await read())?.hover?.node.backendNodeId).not.toBe((await read())?.selected?.node.backendNodeId)
    await expectLine(app, contentsId, onLine(U), true, 'the hover outline is drawn on a held page')

    await flow.ui.openBubble(selected)
    // A live page draws the element's line itself under the menu; a native view's still picture never has it.
    if (await flow.ui.pageStaysOnScreen()) {
      await expect.poll(async () => (await read())?.hidden, { timeout: PICK_WAIT_MS }).toBe(false)
      await expectLine(app, contentsId, onLine(T), true, 'the page draws the element’s line under the menu')
    } else {
      expect((await read())?.hidden).toBe(true)
      const shown = await flow.stillPaint()
      expect(near(shown(...onLine(T)), LINE), 'the still picture has no outline').toBe(false)
    }
    await flow.ui.pressInMenu('Escape')
    await expect(flow.ui.actions).toBeHidden({ timeout: PICK_WAIT_MS })
    await expect.poll(async () => (await read())?.hidden, { timeout: PICK_WAIT_MS }).toBe(false)
    await expectLine(app, contentsId, onLine(T), true, 'the selected outline is back after the menu')

    await flow.pickButton.click()
    await flow.waitForActive(false)
    expect(await read()).toMatchObject({ hover: null, selected: null, hidden: false })
    await expectLine(app, contentsId, onLine(T), false, 'no outline after Select mode')
    const records = await pageExec<number>(app, contentsId, 'window.__a6Records')
    const childrenKept = await pageExec<boolean>(app, contentsId, 'document.documentElement.childElementCount === window.__a6Children')
    test.info().annotations.push({ type: 'A6 page mutations', description: `${records} records` })
    expect(records, 'nothing was added to or changed in the page').toBe(0)
    expect(childrenKept).toBe(true)
  })
})

test.describe('A6: the Select menu open over a live page', () => {
  for (const wheel of WHEELS) test(`the element’s line and its "…" bubble follow a ${wheel} wheel and never cross the menu`, async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    test.skip(wheel === 'real' && process.platform !== 'darwin', 'a real wheel: the macOS input helper only')
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    await pageExec(app, contentsId, `document.body.style.height = '4000px'; true`)
    type Band = { strips: Array<{ rect: { x: number; y: number; width: number; height: number } }> } | null
    const longest = async (): Promise<number> => {
      const band = await mainHook<Band>(app, 'pick', 'band', tabId)
      return Math.max(0, ...(band?.strips ?? []).map(({ rect }) => Math.max(rect.width, rect.height)))
    }

    await flow.pickButton.click()
    await flow.waitForActive(true)
    const { selected } = await flow.selectByClick('#t', 'div#t', { open: false })
    await flow.ui.waitForBubble(selected)
    const drawn = (await mainHook<Band>(app, 'pick', 'band', tabId))!.strips.find(({ rect }) => rect.width === ACTION_BUBBLE_SIZE_PX)!.rect
    await flow.ui.openBubble(selected)
    /** The top of the bubble the page draws: its body has the line's colour. */
    const bubbleTop = (): Promise<number> => lineTop(app, contentsId, drawn.x + 2)
    await expect.poll(bubbleTop, { timeout: PICK_WAIT_MS, message: 'the bubble stays where it was' }).toBe(drawn.y)
    await expect.poll(() => lineTop(app, contentsId, T.x - 1), { timeout: PICK_WAIT_MS, message: 'the line is in the page under the menu' }).toBe(T.y - 2)
    await expect.poll(longest, { timeout: PICK_WAIT_MS, message: 'the band, a window above the menu, draws nothing' }).toBe(0)
    await expect.poll(async () => (await flow.state()).frozen, { timeout: PICK_WAIT_MS, message: 'the page is paused under the menu' }).toBe(true)

    await turnWheel(wheel, flow, 120, 500, 80)
    await expect.poll(() => lineTop(app, contentsId, T.x - 1), { timeout: PICK_WAIT_MS, message: 'the line moved with the page' }).toBe(T.y - 2 - 80)
    expect(await bubbleTop(), 'the bubble moved with it').toBe(drawn.y - 80)
    await expect(flow.ui.actions).toBeVisible()

    await flow.ui.pressInMenu('Escape')
    await expect(flow.ui.actions).toBeHidden({ timeout: PICK_WAIT_MS })
    expect(await pageExec<number>(app, contentsId, 'scrollY')).toBe(80)
    await expect.poll(longest, { timeout: PICK_WAIT_MS, message: 'the bubble is back at the element' }).toBe(ACTION_BUBBLE_SIZE_PX)
  })
})

/** Adds an inline element that starts in the middle of its first line: its first box is not the corner of the box around it. */
const WRAPPED_TEXT = `(() => {
  const p = document.createElement('p')
  p.style.cssText = 'position:absolute;left:60px;top:200px;width:200px;margin:0;font:20px/20px monospace;background:#fff'
  p.innerHTML = 'Start <span id="wrapped">of a text that goes on over several lines</span>'
  document.body.append(p)
  return true
})()`

test.describe('A6: a right-click on the selected element', () => {
  test('text on several lines: beside its first line it opens nothing, on a line it opens the menu there; so does Ctrl+click on macOS', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    await pageExec(app, contentsId, WRAPPED_TEXT)
    await flow.pickButton.click()
    await flow.waitForActive(true)
    const { selected } = await flow.selectByClick('#wrapped', 'span#wrapped', { open: false })
    await flow.ui.waitForBubble(selected)

    // On "Start": inside the box around the lines, on none of them. Input is handled in order, so where the menu then
    // opens says that this press opened none: it would have opened there.
    const press = { x: Math.round(selected.x + 40), y: Math.round(selected.y + 45) }
    await flow.passClickWindows()
    await flow.click(selected.x + 10, selected.y + 10, 'right')
    await flow.click(press.x, press.y, 'right')
    const expectMenuAtPress = async (): Promise<void> => {
      await expect(flow.ui.actions).toBeVisible({ timeout: PICK_WAIT_MS })
      const [menu, area] = await Promise.all([flow.ui.actions.boundingBox(), window.locator('#erf-page-host [data-tab-id]').first().boundingBox()])
      expect(Math.abs(menu!.x - area!.x - press.x), 'the menu opens at the pointer').toBeLessThanOrEqual(12)
      expect(Math.abs(menu!.y - area!.y - press.y), 'the menu opens at the pointer').toBeLessThanOrEqual(12)
    }
    await expectMenuAtPress()
    await flow.ui.pressInMenu('Escape')
    await expect(flow.ui.actions).toBeHidden({ timeout: PICK_WAIT_MS })

    // Elsewhere a Ctrl+click is a left click: only macOS makes it a right one.
    if (process.platform !== 'darwin') return
    // The engine says nothing of Ctrl with the press: the key itself is heard before it, as a user's is. Its release is
    // not sent – with the menu open the page has no keyboard focus.
    const ctrlDown = { type: 'keyDown', keyCode: 'Control', modifiers: ['control'] }
    // Ctrl+C, then a plain click on the first line: it opens no menu, or the menu would be there and not at the press.
    await flow.passClickWindows()
    await flow.input([ctrlDown, { type: 'keyDown', keyCode: 'C', modifiers: ['control'] }])
    await flow.click(selected.x + 100, selected.y + 10)
    await flow.passClickWindows()
    await flow.input([ctrlDown])
    await flow.click(press.x, press.y, 'left', 1, ['control'])
    await expectMenuAtPress()
  })

  test('opens the Select menu at the pointer, and the bubble of text on several lines stays where it was', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    test.skip(process.platform !== 'darwin', 'a real right-click: the macOS input helper only')
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    await pageExec(app, contentsId, WRAPPED_TEXT)
    type Band = { strips: Array<{ rect: { x: number; y: number; width: number } }> } | null

    await flow.pickButton.click()
    await flow.waitForActive(true)
    const { selected } = await flow.selectByClick('#wrapped', 'span#wrapped', { open: false })
    await flow.ui.waitForBubble(selected)
    const drawn = (await mainHook<Band>(app, 'pick', 'band', tabId))!.strips.find(({ rect }) => rect.width === ACTION_BUBBLE_SIZE_PX)!.rect

    const press = { x: selected.x + 40, y: selected.y + 45 }
    await flow.passClickWindows()
    MacosRealInput.start().rightClick(...(await screenOf(app, window, press.x, press.y)))
    await expect(flow.ui.actions).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.ui.actions).toHaveAccessibleName(/^span#wrapped, /)
    const [menu, area] = await Promise.all([flow.ui.actions.boundingBox(), window.locator('#erf-page-host [data-tab-id]').first().boundingBox()])
    expect(Math.abs(menu!.x - area!.x - press.x), 'the menu opens at the pointer').toBeLessThanOrEqual(12)
    expect(Math.abs(menu!.y - area!.y - press.y), 'the menu opens at the pointer').toBeLessThanOrEqual(12)

    // Near the body's top left corner, clear of its dots.
    await expect
      .poll(async () => near(await pagePixel(app, contentsId, drawn.x + 4, drawn.y + 4), LINE), { timeout: PICK_WAIT_MS, message: 'the bubble stays where it was' })
      .toBe(true)
    await window.screenshot({ path: test.info().outputPath('right-click-menu.png') })
    // Still open after the button went up: the release closes nothing.
    await expect(flow.ui.actions).toBeVisible()
    await flow.ui.pressInMenu('Escape')
    await expect(flow.ui.actions).toBeHidden({ timeout: PICK_WAIT_MS })
  })
})

test.describe('A6: a selected element on a scrolled page', () => {
  for (const wheel of WHEELS) test(`its "…" bubble follows a ${wheel} wheel, down and back up, and still opens the menu`, async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    test.skip(wheel === 'real' && process.platform !== 'darwin', 'a real wheel: the macOS input helper only')
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    await pageExec(app, contentsId, `document.body.style.height = '4000px'; true`)
    type Band = { strips: Array<{ rect: { x: number; y: number; width: number } }> } | null
    const bubbleTop = async (): Promise<number> =>
      (await mainHook<Band>(app, 'pick', 'band', tabId))?.strips.find(({ rect }) => rect.width === ACTION_BUBBLE_SIZE_PX)?.rect.y ?? -1

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.selectByClick('#t', 'div#t', { open: false })
    await expect.poll(async () => (await flow.state()).held, { timeout: PICK_WAIT_MS, message: 'the page is held for its selection' }).toBe(true)
    const top = await bubbleTop()
    expect(top).toBeGreaterThan(0)

    for (const [turn, scrolled] of [[80, 80], [60, 140], [-140, 0]] as const) {
      await turnWheel(wheel, flow, 120, 500, turn)
      await expect.poll(() => lineTop(app, contentsId, T.x - 1), { timeout: PICK_WAIT_MS, message: `the line at scroll ${scrolled}` }).toBe(T.y - 2 - scrolled)
      await expect.poll(bubbleTop, { timeout: PICK_WAIT_MS, message: `the bubble at scroll ${scrolled}` }).toBe(top - scrolled)
    }
    await turnWheel(wheel, flow, 120, 500, 80)
    await expect.poll(bubbleTop, { timeout: PICK_WAIT_MS }).toBe(top - 80)
    await flow.ui.openBubble({ ...T, y: T.y - 80 })
    await expect(flow.ui.actions).toBeVisible()
  })

  test('a zoom step shows at once, and the line and the bubble go with the element', async ({ appWithTestProject: app, windowWithTestProject: window, browserServers }) => {
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    type Band = { strips: Array<{ rect: { y: number; width: number } }> } | null
    const bubbleTop = async (): Promise<number> =>
      (await mainHook<Band>(app, 'pick', 'band', tabId))?.strips.find(({ rect }) => rect.width === ACTION_BUBBLE_SIZE_PX)?.rect.y ?? -1

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.selectByClick('#t', 'div#t', { open: false })
    await expect.poll(async () => (await flow.state()).held, { timeout: PICK_WAIT_MS, message: 'the page is held for its selection' }).toBe(true)
    const top = await bubbleTop()
    const line = await lineTop(app, contentsId, T.x + T.width / 2)
    expect(line).toBeGreaterThan(0)

    await window.getByRole('button', { name: 'Zoom in' }).click()
    // At 110 % everything in the page is 1.1 times as far from its top; the line's own 2 DIP stay.
    await expect.poll(() => lineTop(app, contentsId, (T.x + T.width / 2) * 1.1), { timeout: PICK_WAIT_MS, message: 'the page draws the new zoom' }).toBe(Math.round(T.y * 1.1) - 2)
    await expect.poll(async () => (await bubbleTop()) - top, { timeout: PICK_WAIT_MS, message: 'the bubble moved with the element' }).toBeGreaterThan(0)
    expect((await engineOutline(app, tabId))?.selected).not.toBeNull()
  })
})

// ── The <webview> page host (own engine only) ────────────────────────────────

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

let appDisplay = ''
const xdotool = (...args: string[]): void => {
  execFileSync('xdotool', args, { env: { ...process.env, DISPLAY: appDisplay }, timeout: 30_000 })
}

/** The screen point (X, DIP = px at scale 1) of a page CSS point, from the page host's placeholder in the window. */
async function screenOf(app: ElectronApplication, window: Page, x: number, y: number): Promise<[number, number]> {
  const clip = await window.locator('#erf-page-host [data-tab-id]').first().evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  const origin = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
  return [Math.round(origin.x + clip.x + x), Math.round(origin.y + clip.y + y)]
}

test.describe('A6: Select mode outlines drawn by the engine (<webview> page host)', () => {
  
  test('real pointer: the hit is the element under it, Chromium draws the hover and selected outlines, nothing enters the page, the end clears them', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserTabs,
    browserServers
  }) => {
    test.skip(process.platform !== 'linux', 'real X input (xdotool)')
    const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
    expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
    appDisplay = await app.evaluate(() => process.env.DISPLAY ?? '')
    expect(appDisplay).toMatch(/^:\d+/)

    expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
    await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: PICK_WAIT_MS }).toBe(1)
    const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
    const url = browserServers.sites.static.url('/probes/page.html')
    await browserTabs.navigate(tabId, url)
    await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
    const contentsId = await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')!.id)
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    const read = (): Promise<EngineOutlineRead | null> => engineOutline(app, tabId)
    const label = async (): Promise<string> => (await mainHook<{ label: string } | null>(app, 'pick', 'highlight', tabId))?.label ?? ''

    // Select mode from the toolbar (Erfana's own DOM).
    await window.locator(`[data-tab-id="${tabId}"]`).first().waitFor({ state: 'attached' })
    await window.getByRole('button', { name: 'Select mode', exact: true }).first().click()
    await expect.poll(async () => (await mainHook<{ active: boolean }>(app, 'pick', 'state', tabId)).active, { timeout: PICK_WAIT_MS }).toBe(true)

    // A real pointer over #t's centre: the hit must be #t – a point taken in window coordinates would land 1 page
    // origin lower and right, on nothing.
    const [tx, ty] = await screenOf(app, window, T.x + T.width / 2, T.y + T.height / 2)
    let wiggle = 0
    await expect
      .poll(
        async () => {
          xdotool('mousemove', String(tx + (wiggle++ % 2)), String(ty))
          return label()
        },
        { timeout: PICK_WAIT_MS, message: 'the real pointer outlines div#t' }
      )
      .toMatch(/^div#t /)
    expect((await read())?.support).toBe('present')
    await expectLine(app, contentsId, onLine(T), true, 'the hover outline is in the guest’s picture')

    // A real click selects #t; the engine draws its line and the band draws the bubble.
    // The first click on a page that did not have focus only gives it focus (025-FR-048): click until it selects.
    await expect
      .poll(
        async () => {
          if ((await read())?.selected == null) xdotool('click', '1')
          return (await read())?.selected?.node.backendNodeId ?? null
        },
        { timeout: PICK_WAIT_MS, message: 'a real click selects div#t' }
      )
      .not.toBeNull()
    expect(await label()).toMatch(/^div#t /)
    await expectLine(app, contentsId, onLine(T), true, 'the selected outline is in the guest’s picture')

    // The "…" bubble is host-drawn on the band (screen DIP). A real click on it opens the Select menu.
    type BandRead = { bounds: { x: number; y: number }; strips: Array<{ tone: string; rect: { x: number; y: number; width: number; height: number } }> }
    let bubble: { x: number; y: number } | null = null
    await expect
      .poll(
        async () => {
          const band = await mainHook<BandRead | null>(app, 'pick', 'band', tabId)
          const strip = band?.strips.find((s) => s.rect.width === ACTION_BUBBLE_SIZE_PX && s.rect.height === ACTION_BUBBLE_SIZE_PX)
          bubble = band === null || strip === undefined ? null : { x: band.bounds.x + strip.rect.x, y: band.bounds.y + strip.rect.y }
          return bubble !== null
        },
        { timeout: PICK_WAIT_MS, message: 'the bubble is on the band' }
      )
      .toBe(true)
    const at = bubble as unknown as { x: number; y: number }
    const menu = window.getByTestId('browser-select-menu')
    await expect
      .poll(
        async () => {
          if (!(await menu.isVisible())) xdotool('mousemove', String(at.x + 12), String(at.y + 12), 'click', '1')
          return menu.isVisible()
        },
        { timeout: PICK_WAIT_MS, message: 'a real click on the bubble opens the Select menu' }
      )
      .toBe(true)
    await expect.poll(async () => (await read())?.hidden, { timeout: PICK_WAIT_MS }).toBe(false)
    await expectLine(app, contentsId, onLine(T), true, 'the page draws the element’s line under the menu')
    // The menu opens just below the bubble (window coordinates): the guest's point is not shifted by the page origin.
    const origin = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
    const box = await menu.boundingBox()
    test.info().annotations.push({ type: 'A6 webview menu vs bubble (screen DIP)', description: JSON.stringify({ menu: box && { x: origin.x + box.x, y: origin.y + box.y }, bubble: at }) })
    expect(Math.abs(origin.x + box!.x - at.x), 'the menu’s left edge is at the bubble’s').toBeLessThanOrEqual(8)
    expect(Math.abs(origin.y + box!.y - (at.y + ACTION_BUBBLE_SIZE_PX)), 'the menu’s top is just below the bubble').toBeLessThanOrEqual(12)
    xdotool('key', 'Escape')
    await expect(menu).toBeHidden({ timeout: PICK_WAIT_MS })
    await expect.poll(async () => (await read())?.hidden, { timeout: PICK_WAIT_MS }).toBe(false)
    await expectLine(app, contentsId, onLine(T), true, 'the selected outline is back after the menu')

    // Select mode off from the toolbar: the outlines go; nothing ever entered the page.
    await window.getByRole('button', { name: 'Select mode', exact: true }).first().click()
    await expect.poll(async () => (await mainHook<{ active: boolean }>(app, 'pick', 'state', tabId)).active, { timeout: PICK_WAIT_MS }).toBe(false)
    expect(await read()).toMatchObject({ hover: null, selected: null, hidden: false })
    await expectLine(app, contentsId, onLine(T), false, 'no outline after Select mode')
    expect(await pageExec<number>(app, contentsId, 'window.__a6Records')).toBe(0)
    expect(await pageExec<boolean>(app, contentsId, 'document.documentElement.childElementCount === window.__a6Children')).toBe(true)
  })
})
