// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Device mode on the `<webview>` engine (engine plan A5, `docs/engine/plan/03-app-migration.md` § P5;
 * 025-FR-012):
 *
 * - **Fit (T5.1)**: at Phone, Tablet and both landscapes the page element is placed where main placed the
 *   page – fitted and centred in the page area, as the native view is – and the page answered that scale;
 *   the device's far corner box is drawn there (a pixel of the window). Full width fills the area again.
 * - **Width only**: after a debugger detach Phone falls back to the width-only fit, and the element is the
 *   preset's width, centred.
 * - **Touch (T5.3)**: off at every device preset on this engine – no touch points, no touch events – and the
 *   device mode still verifies as a match; the snapshot says touch emulation is off.
 * - **Device screenshot (T5.2)**: the re-probe through the device hook. Unlike the native view on Linux, the
 *   guest answers, at the device size × its pixel ratio; while it runs the element shows the page at that size,
 *   cropped (no element equivalent of the native "hold out"), so a pick capture on this engine keeps the
 *   view-size image (`BrowserPicks`). What the element showed meanwhile is recorded as an annotation.
 *
 * - **Close**: a tab closed at Phone or Tablet does not take the app down (it did, once: SIGSEGV on the detach).
 *
 * Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import sharp from 'sharp'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { deviceState, type DevicePreset } from './pages/browser-device.page'
import type { BrowserTabPage } from './pages/browser-tab.page'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'

const WAIT_MS = 15_000

interface Rect {
  x: number
  y: number
  width: number
  height: number
}
interface Placement {
  clip: Rect
  view: Rect
  fit: { kind: string; scale: number } | null
}

const SIZES: Record<DevicePreset, { width: number; height: number }> = {
  phone: { width: 390, height: 844 },
  phoneLandscape: { width: 844, height: 390 },
  tablet: { width: 768, height: 1024 },
  tabletLandscape: { width: 1024, height: 768 }
}


/** Open one browser tab through the dock (the `<webview>` page host), load the corners page; its tab id and page. */
async function openCorners(window: Page, browserTabs: BrowserTabPage, url: string): Promise<BrowserPagePage> {
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
  await window.evaluate((op) => (window as unknown as { __erfanaTest: { dock(o: unknown): unknown } }).__erfanaTest.dock(op), { kind: 'openBrowser' } as DockTestOp)
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(1)
  const tabId = await window.locator('#erf-page-host [data-tab-id]').evaluate((e) => (e as HTMLElement).dataset.tabId ?? '')
  await browserTabs.navigate(tabId, url)
  const page = browserTabs.page(tabId)
  await page.waitForLoaded(url)
  return page
}

/** Choose `preset` and wait until it applied, its document loaded and the verify of its generation matched. */
async function choose(app: ElectronApplication, browserTabs: BrowserTabPage, page: BrowserPagePage, preset: DevicePreset | 'full'): Promise<void> {
  await browserTabs.choosePreset(page.tabId, preset)
  await expect
    .poll(async () => {
      const s = await deviceState(app, page.tabId)
      const verified = preset === 'full' || (s.lastVerify !== null && s.lastVerify.generation === s.generation && s.lastVerify.match)
      return s.applied === preset && s.pending === null && verified
    }, { timeout: WAIT_MS, message: `${preset} applied and verified` })
    .toBe(true)
  await page.waitFor(`document.readyState === 'complete'`, `the page at ${preset}`)
}

const placement = (app: ElectronApplication, tabId: string): Promise<Placement> => testHook<Placement>(app, 'page', 'placement', tabId)

/** The shown page element's and its clip's rectangles in the window (CSS px, rounded). */
const elementRects = (window: Page): Promise<{ clip: Rect; page: Rect } | null> =>
  window.evaluate(() => {
    const clip = document.querySelector('#erf-page-host [data-shown="true"]')
    const page = clip?.querySelector('webview')
    if (clip == null || page == null) return null
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
    }
    return { clip: rect(clip), page: rect(page) }
  })

/**
 * Main's placement once the element sits on it (window zoom 1: DIP = CSS px) and it held for two reads: a
 * notice row above the page can still arrive and move both.
 */
async function settledPlacement(app: ElectronApplication, window: Page, tabId: string, what: string): Promise<Placement> {
  let last = ''
  await expect
    .poll(async () => {
      const placed = await placement(app, tabId)
      const element = (await elementRects(window))!.page
      const now = JSON.stringify(placed)
      const held = now === last
      last = now
      if (offBy(element, placed.view) > 1) return `element ${JSON.stringify(element)}, main ${now}`
      return held ? 'settled' : `main's placement changed to ${now}`
    }, { timeout: WAIT_MS, intervals: [100], message: `${what}: the element on main's placement` })
    .toBe('settled')
  return JSON.parse(last) as Placement
}

/** The largest difference between two rectangles' sides. */
const offBy = (a: Rect, b: Rect): number => Math.max(...(['x', 'y', 'width', 'height'] as const).map((k) => Math.abs(a[k] - b[k])))

/** How many pixels of two same-size PNG pictures differ. */
async function differingPixels(a: Buffer, b: Buffer): Promise<number> {
  const pa = await sharp(a).ensureAlpha().raw().toBuffer()
  const pb = await sharp(b).ensureAlpha().raw().toBuffer()
  let count = 0
  for (let k = 0; k < Math.min(pa.length, pb.length); k += 4) if (pa[k] !== pb[k] || pa[k + 1] !== pb[k + 1] || pa[k + 2] !== pb[k + 2]) count += 1
  return count + Math.abs(pa.length - pb.length) / 4
}

/** The window's pixel at `at` (CSS px) as `#rrggbb`. */
async function pixelAt(window: Page, at: { x: number; y: number }): Promise<string> {
  const ratio = await window.evaluate(() => globalThis.devicePixelRatio)
  const { data, info } = await sharp(await window.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (Math.round(at.y * ratio) * info.width + Math.round(at.x * ratio)) * info.channels
  return `#${[data[i], data[i + 1], data[i + 2]].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('')}`
}

test.describe('A5 device mode on the <webview> engine', () => {
  test('each device preset places the page element fitted and centred where main placed it, with touch as on the device; Full width fills the area again', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserTabs,
    browserServers
  }) => {
    const page = await openCorners(window, browserTabs, browserServers.sites.static.url('/device/corners.html'))
    for (const preset of ['phone', 'tablet', 'phoneLandscape', 'tabletLandscape'] as const) {
      await choose(app, browserTabs, page, preset)
      const device = SIZES[preset]
      // Main's placement, with the element on it: the device fitted into the area (never larger than it), centred.
      const placed = await settledPlacement(app, window, page.tabId, preset)
      const want = Math.min(1, placed.clip.width / device.width, placed.clip.height / device.height)
      expect(placed.fit?.kind, `${preset}: device fit`).toBe('device')
      expect(Math.abs((placed.fit?.scale ?? 0) - want), `${preset}: scale ${placed.fit?.scale} vs ${want}`).toBeLessThan(0.01)
      expect(placed.view.width).toBeLessThanOrEqual(placed.clip.width)
      expect(placed.view.height).toBeLessThanOrEqual(placed.clip.height)
      expect(Math.abs(placed.view.x - (placed.clip.x + Math.floor((placed.clip.width - placed.view.width) / 2))), `${preset}: centred`).toBeLessThanOrEqual(1)
      // The page answered that scale, and lays out at the device's size.
      await expect.poll(async () => Math.abs(((await deviceState(app, page.tabId)).answeredScale ?? 0) - (placed.fit?.scale ?? 1)), { timeout: WAIT_MS }).toBeLessThan(0.001)
      expect(await page.eval<number[]>('[innerWidth, screen.width, screen.height]')).toEqual([device.width, device.width, device.height])
      // The far corner box is drawn inside the placed view: the whole device fits on screen.
      const s = placed.fit?.scale ?? 1
      const corner = { x: placed.view.x + placed.view.width - 20 * s, y: placed.view.y + placed.view.height - 20 * s }
      await expect.poll(() => pixelAt(window, corner), { timeout: WAIT_MS, message: `${preset}: the bottom-right box at ${JSON.stringify(corner)}` }).toBe('#f9a825')
      expect(await page.eval<unknown>("({ points: navigator.maxTouchPoints, events: 'ontouchstart' in window })"), `${preset}: touch`).toEqual({ points: 1, events: true })
    }
    await choose(app, browserTabs, page, 'full')
    await expect.poll(async () => { const r = (await elementRects(window))!; return offBy(r.page, r.clip) }, { timeout: WAIT_MS, message: 'Full width: the element fills the page area' }).toBeLessThanOrEqual(1)
    expect((await placement(app, page.tabId)).fit).toBeNull()
  })

  test('after a debugger detach Phone falls back to the width-only fit: the element is 390 px wide, centred', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserTabs,
    browserServers
  }) => {
    const page = await openCorners(window, browserTabs, browserServers.sites.static.url('/device/corners.html'))
    expect(await testHook<boolean>(app, 'device', 'fault', page.tabId, 'detach')).toBe(true)
    await browserTabs.choosePreset(page.tabId, 'phone')
    await expect.poll(async () => (await deviceState(app, page.tabId)).mechanism, { timeout: WAIT_MS }).toBe('desktop-fit')
    const placed = await settledPlacement(app, window, page.tabId, 'width only')
    const area = placed.clip
    expect(placed.view.width).toBe(Math.min(390, area.width))
    expect(Math.abs(placed.view.x - (area.x + Math.floor((area.width - placed.view.width) / 2)))).toBeLessThanOrEqual(1)
  })

  test('T5.2 re-probe: the device-size screenshot answers at the device size on this engine, and the page is drawn as before afterwards (what it shows meanwhile is recorded)', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserTabs,
    browserServers
  }) => {
    const page = await openCorners(window, browserTabs, browserServers.sites.static.url('/device/corners.html'))
    await choose(app, browserTabs, page, 'phone')
    // Settled: the element on main's placement, and two window pictures of it in a row the same (a notice row
    // above the page can still arrive and move it).
    const onPlacement = async (): Promise<number> => offBy((await elementRects(window))!.page, (await placement(app, page.tabId)).view)
    await expect.poll(onPlacement, { timeout: WAIT_MS }).toBeLessThanOrEqual(1)
    let region = (await elementRects(window))!.page
    let baseline = await window.screenshot({ clip: region })
    await expect
      .poll(async () => {
        const now = (await elementRects(window))!.page
        const frame = await window.screenshot({ clip: now })
        const same = offBy(now, region) === 0 && (await differingPixels(frame, baseline)) === 0
        region = now
        baseline = frame
        return same
      }, { timeout: WAIT_MS, message: 'the page settled' })
      .toBe(true)
    // The screenshot, with the element pictured over and over while it runs: how many pictures differ.
    let done = false
    const started = Date.now()
    const taking = testHook<{ width: number; height: number } | null>(app, 'device', 'deviceScreenshot', page.tabId).finally(() => (done = true))
    let frames = 0
    let differing = 0
    while (!done) {
      frames += 1
      if ((await differingPixels(baseline, await window.screenshot({ clip: region }))) > 0) differing += 1
    }
    const shot = await taking
    const note = `${process.platform}: ${JSON.stringify(shot)} in ${Date.now() - started} ms; ${differing} of ${frames} pictures of the element taken meanwhile differ from before`
    test.info().annotations.push({ type: 'A5 T5.2 device screenshot', description: note })
    console.log(`A5 T5.2 device screenshot ${note}`)
    // Unlike the native view on Linux (025-FR-034 documented limit), the <webview> guest answers, at 390 × 844 × 3.
    expect(shot).toEqual({ width: 1170, height: 2532 })
    // Afterwards the page is placed and drawn as before (a few pixels of anti-aliasing aside).
    await expect.poll(onPlacement, { timeout: WAIT_MS }).toBeLessThanOrEqual(1)
    await expect
      .poll(async () => (await differingPixels(baseline, await window.screenshot({ clip: region }))) / (region.width * region.height), { timeout: WAIT_MS, message: 'the page looks as before' })
      .toBeLessThan(0.001)
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', mechanism: 'device' })
  })

  for (const preset of ['phone', 'tablet'] as const) {
    test(`closing a tab at ${preset} leaves the app running`, async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
      const page = await openCorners(window, browserTabs, browserServers.sites.static.url('/device/corners.html'))
      await choose(app, browserTabs, page, preset)
      await new BrowserTabUiPage(app, window).closeAll()
      await expect(window.locator('#erf-page-host [data-tab-id]')).toHaveCount(0)
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBeGreaterThan(0)
    })
  }
})
