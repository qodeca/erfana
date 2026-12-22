// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's outlines drawn by Chromium (engine plan A6, `src/main/services/browser/pick/pickEngineOutline.ts`;
 * G-24 on the real engine, `docs/engine/plan/04-security.md` § 4.7).
 *
 * On Erfana's own engine (`ERFANA_ENGINE=own`, fix 4 built in) the hover and the selected element's line are the
 * engine's persistent outlines:
 * - the engine paints them: they are in the page's own `capturePage` image, where Erfana's band never is;
 * - nothing is added to the page – a MutationObserver installed before Select mode sees no record, and the
 *   document element keeps its children;
 * - a capture hides them (its still image has no line), they stay hidden under the menu, and come back after it;
 * - Select mode's end clears them.
 * On stock Electron the same steps show the fallback – the band for the hover and the in-page mark for the
 * selection (the observer sees the mark's node) – the control that the page-side checks can fail.
 *
 * Runs on the native page view (both lanes) and on the `<webview>` page host (own engine only, where it must not
 * skip), the latter with real X input (`xdotool`) so the pointer reaches the guest as a user's does – the
 * coordinate path of a guest's mouse events. Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { mainHook } from './pages/browser-pick.page'
import { ACTION_BUBBLE_SIZE_PX } from '../src/shared/comments/overlayCore/actionBubble'

const OWN = process.env.ERFANA_ENGINE === 'own'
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

test.use({ needsOsFocus: true })

test.describe('A6: Select mode outlines drawn by the engine (native page view)', { tag: '@engine:view-only' }, () => {
  test('own engine: hover and selected outlines are Chromium’s, nothing enters the page, a capture hides them, the end clears them; stock: the band and the in-page mark', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserServers
  }) => {
    const flow = await PickFlow.open(app, window)
    await flow.load(browserServers.sites.static.url('/probes/page.html'))
    const tabId = await flow.tabId()
    const contentsId = (await flow.panel.hookTab()).webContentsId
    expect(await pageExec(app, contentsId, TARGET_PAGE)).toBe(true)
    const innerWidth = await pageExec<number>(app, contentsId, 'innerWidth')
    expect(innerWidth).toBeGreaterThan(T.x + T.width)
    const read = (): Promise<EngineOutlineRead | null> => engineOutline(app, tabId)

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.hover('#t', 'div#t')
    await expect.poll(async () => (await read())?.support, { timeout: PICK_WAIT_MS }).toBe(OWN ? 'present' : 'missing')
    const band = await mainHook<{ strips: Array<{ tone: string }> } | null>(app, 'pick', 'band', tabId)
    if (OWN) {
      await expect.poll(async () => (await read())?.hover !== null).toBe(true)
      // Painted by the page's own process: in its capturePage image. The band draws no hover.
      await expectLine(app, contentsId, onLine(T), true, 'the hover outline is in the page’s picture')
      expect(band?.strips.some((s) => s.tone === 'fill') ?? false).toBe(false)
    } else {
      expect(band?.strips.some((s) => s.tone === 'fill')).toBe(true)
      // The band is Erfana's own surface: never in the page's picture.
      await expectLine(app, contentsId, onLine(T), false, 'the band is not in the page’s picture')
    }

    const { selected } = await flow.selectByClick('#t', 'div#t', { open: false })
    if (OWN) {
      await expect.poll(async () => (await read())?.selected !== null).toBe(true)
      // D9 holds the page once the selection is drawn: the outline must be on screen by then.
      await expect.poll(async () => (await flow.state()).held, { timeout: PICK_WAIT_MS, message: 'the page is held for its selection' }).toBe(true)
      await expectLine(app, contentsId, onLine(T), true, 'the selected outline is in the page’s picture')
      // A hover while the page is held for the selection.
      await flow.hoverBox(U, 'div#u')
      await expect.poll(async () => (await read())?.hover?.node.backendNodeId).not.toBe((await read())?.selected?.node.backendNodeId)
      await expectLine(app, contentsId, onLine(U), true, 'the hover outline is drawn on a held page')
    }

    await flow.ui.openBubble(selected)
    // The capture's still image never shows the line, on either engine.
    const still = await flow.stillPaint()
    test.info().annotations.push({ type: 'A6 still pixel', description: JSON.stringify(still(...onLine(T))) })
    expect(near(still(...onLine(T)), LINE), 'the capture has no outline').toBe(false)
    // The page view is out of the window under the still image here, so its own picture is not read now.
    if (OWN) expect((await read())?.hidden).toBe(true)
    await flow.ui.pressInMenu('Escape')
    await expect(flow.ui.actions).toBeHidden({ timeout: PICK_WAIT_MS })
    if (OWN) {
      await expect.poll(async () => (await read())?.hidden, { timeout: PICK_WAIT_MS }).toBe(false)
      await expectLine(app, contentsId, onLine(T), true, 'the selected outline is back after the menu')
    }

    await flow.pickButton.click()
    await flow.waitForActive(false)
    if (OWN) {
      expect(await read()).toMatchObject({ hover: null, selected: null, hidden: false })
      await expectLine(app, contentsId, onLine(T), false, 'no outline after Select mode')
    }
    const records = await pageExec<number>(app, contentsId, 'window.__a6Records')
    const childrenKept = await pageExec<boolean>(app, contentsId, 'document.documentElement.childElementCount === window.__a6Children')
    test.info().annotations.push({ type: 'A6 page mutations', description: `${OWN ? 'own' : 'stock'}: ${records} records` })
    if (OWN) {
      expect(records, 'nothing was added to or changed in the page').toBe(0)
      expect(childrenKept).toBe(true)
    } else {
      // The control: the in-page mark's node went in and out of the document.
      expect(records).toBeGreaterThan(0)
    }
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

test.describe('A6: Select mode outlines drawn by the engine (<webview> page host)', { tag: '@engine:webview-only' }, () => {
  test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' } })

  test('real pointer: the hit is the element under it, Chromium draws the hover and selected outlines, nothing enters the page, the end clears them', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserTabs,
    browserServers
  }) => {
    test.skip(process.platform !== 'linux', 'real X input (xdotool)')
    const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
    if (OWN) expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
    test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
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
    expect((await read())?.hidden, 'the outlines are hidden while the capture and its menu are up').toBe(true)
    await expectLine(app, contentsId, onLine(T), false, 'no outline in the guest’s picture under the menu')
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
