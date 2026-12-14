// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 one coordinate space for Select mode at Phone (plan § 3, `pick/pageGeometry.ts`):
 * layout-viewport CSS px through the fit scale, the zoom and the pinch.
 *
 * - Taps on targets at the four corners and the centre of the device land on
 *   their element at fit 1.0, about 0.7 (height-driven) and about 0.5.
 * - The pick outline – the highlight's box and Erfana's band on the screen –
 *   matches each corner target's box within 1 px, at fit 1.0 and about 0.5.
 * - A page without a viewport tag, zoomed out to 980 px and then zoomed in by a
 *   double tap (pan and pinch scale both change): the pick finds the element
 *   under the pointer and its outline matches within 1 px.
 *
 * - At Phone landscape (#499 addition) the corner taps and the outline hold at
 *   about 0.5 too.
 *
 * Input is main-side `sendInputEvent` in view DIP; condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { PAGE_AREA } from './pages/browser-tab.page'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { applyPreset, deviceState } from './pages/browser-device.page'
import { expectBoxNear, openPicker, type PickDriver } from './pages/browser-pick.page'
import { cssToDip, doubleTapDip, drawnScale, pinch, rectOf, sendMouse, tapDip, type Rect } from './pages/browser-device-input.page'

const WAIT_MS = 15_000
/** One short wheel turn (view DIP): pans the double-tapped page some 40 CSS px, less than the paragraph's top margin. */
const PAN_WHEEL_DELTA = 16
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'centre'] as const

interface Placement {
  clip: Rect
  view: Rect
  fit: { kind: string; scale: number } | null
}
interface BandState {
  bounds: Rect
  strips: Array<{ tone: string; rect: Rect }>
}

const placement = (app: ElectronApplication, tabId: string): Promise<Placement> => testHook(app, 'page', 'placement', tabId)

/** Grow Erfana's window so a page area of `height` fits (fit 1.0 needs the Phone's 844 px). */
async function windowTallEnough(app: ElectronApplication, height: number): Promise<void> {
  await app.evaluate(async ({ BrowserWindow }, h) => {
    await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
    const win = BrowserWindow.getAllWindows()[0]!
    const [width, current] = win.getContentSize()
    if (current! < h) win.setContentSize(Math.max(width!, 1240), h)
  }, PAGE_AREA.y + height + 40)
}

/** Place the page in an area `height` tall and wait until the page answered the new scale. */
async function fitTo(browserTabs: { app: ElectronApplication; moveTo(id: string, r: Rect): Promise<unknown> }, page: BrowserPagePage, height: number): Promise<number> {
  const app = browserTabs.app
  await windowTallEnough(app, height)
  await browserTabs.moveTo(page.tabId, { ...PAGE_AREA, height })
  const want = Math.min(1, PAGE_AREA.width / 390, Math.floor(844 * Math.min(1, height / 844) + 1e-9) / 844)
  await expect.poll(async () => (await placement(app, page.tabId)).view.height, { timeout: WAIT_MS }).toBe(Math.min(844, Math.floor(844 * Math.min(1, height / 844) + 1e-9)))
  await expect.poll(async () => Math.abs((await drawnScale(app, page.tabId)) - want) < 0.01, { timeout: WAIT_MS, message: `the page answered ~${want}` }).toBe(true)
  return drawnScale(app, page.tabId)
}

/** Hover `selector`'s centre in Select mode until the highlight is on it; the move is retried while the page is not ready for hit testing. */
async function hoverOutline(app: ElectronApplication, driver: PickDriver, page: BrowserPagePage, selector: string, at?: { x: number; y: number }) {
  const box = await stableRect(page, selector)
  const point = at ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await expect
    .poll(async () => {
      await sendMouse(app, page.tabId, 'mouseMove', await cssToDip(app, page, { x: point.x + 1, y: point.y }))
      await sendMouse(app, page.tabId, 'mouseMove', await cssToDip(app, page, point))
      const shown = await driver.highlight()
      return shown?.box !== null && shown?.box !== undefined && Math.abs(shown.box.x - box.x) <= 1 && Math.abs(shown.box.y - box.y) <= 1
    }, { timeout: WAIT_MS, message: `the highlight on ${selector}` })
    .toBe(true)
  return box
}

/**
 * `selector`'s box once two reads in a row agree: under device mode text autosizing re-lays a page out when its
 * scale or pointer layout changes (Select mode on, a double tap), which moves what is below the text.
 */
async function stableRect(page: BrowserPagePage, selector: string): Promise<Rect> {
  let last = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await rectOf(page, selector))
      const same = now === last
      last = now
      return same
    }, { timeout: WAIT_MS, intervals: [100], message: `${selector} stopped moving` })
    .toBe(true)
  return JSON.parse(last) as Rect
}

/** The highlight's box and the band on the screen both match `box` within 1 px (CSS px, view DIP). */
async function expectOutline(app: ElectronApplication, driver: PickDriver, page: BrowserPagePage, box: Rect, where: string): Promise<void> {
  await expect
    .poll(async () => {
      const shown = (await driver.highlight())?.box
      return shown === null || shown === undefined ? Infinity : Math.max(...(['x', 'y', 'width', 'height'] as const).map((k) => Math.abs(shown[k] - box[k])))
    }, { timeout: WAIT_MS, message: `${where}: the highlight's box within 1 px of ${JSON.stringify(box)}` })
    .toBeLessThanOrEqual(1)
  expectBoxNear((await driver.highlight())!.box, box, 1)
  const placed = await placement(app, page.tabId)
  const topLeft = await cssToDip(app, page, box)
  const k = (await drawnScale(app, page.tabId)) * (await pinch(page)).scale
  const expected = { x: placed.view.x - placed.clip.x + topLeft.x, y: placed.view.y - placed.clip.y + topLeft.y, width: box.width * k }
  // The band's fill covers the element's box, each edge rounded to whole DIP (#507: the line is 2 DIP outside it);
  // the band is drawn right after the highlight's record, so it is read until it shows this box.
  const offBy = async (): Promise<number | null> => {
    const band = await testHook<BandState | null>(app, 'pick', 'band', page.tabId)
    if (band === null) return null // The engine draws the outline (Wayland): its quad is the box above.
    const fill = band.strips.find((s) => s.tone === 'fill')?.rect
    if (fill === undefined) return Infinity
    return Math.max(Math.abs(fill.x - expected.x), Math.abs(fill.y - expected.y), Math.abs(fill.width - expected.width))
  }
  await expect.poll(async () => (await offBy()) ?? 0, { timeout: WAIT_MS, message: `${where}: the band within 1 DIP of ${JSON.stringify(expected)}` }).toBeLessThanOrEqual(1)
}

test.describe('#499 pick geometry at Phone', () => {
  test('corner taps land on their element at fit 1.0, ~0.7 and ~0.5', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/device/corners.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    for (const height of [900, PAGE_AREA.height, 422]) {
      const scale = await fitTo(browserTabs, page, height)
      for (const id of CORNERS) {
        const box = await rectOf(page, `#${id}`)
        const before = await page.eval<number>(`window.__taps[${JSON.stringify(id)}] || 0`)
        await expect
          .poll(async () => {
            await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
            return page.eval<number>(`window.__taps[${JSON.stringify(id)}] || 0`)
          }, { timeout: WAIT_MS, message: `a tap on ${id} at fit ${scale.toFixed(2)}` })
          .toBeGreaterThan(before)
      }
      // Every tap landed on the box it aimed at: no other box counted one more than its own taps.
      const taps = await page.eval<Record<string, number>>('window.__taps')
      expect(Object.keys(taps).sort()).toEqual([...CORNERS].sort())
    }
  })

  test('the pick outline matches each corner target within 1 px at fit 1.0 and ~0.5', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const driver = await openPicker(browserTabs, browserServers.sites.static.url('/device/corners.html'))
    const page = driver.page
    await applyPreset(browserTabs, page, 'phone')
    for (const height of [900, 422]) {
      const scale = await fitTo(browserTabs, page, height)
      await driver.mode(true)
      await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
      for (const id of CORNERS) {
        const box = await hoverOutline(app, driver, page, `#${id}`)
        await expectOutline(app, driver, page, box, `#${id} at fit ${scale.toFixed(2)}`)
      }
      await driver.mode(false)
      await expect.poll(async () => (await driver.state()).active, { timeout: WAIT_MS }).toBe(false)
    }
  })

  test('a page without a viewport tag, zoomed in by a double tap: the pick finds the element under the pointer and outlines it within 1 px', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const driver = await openPicker(browserTabs, browserServers.sites.static.url('/device/no-viewport.html'))
    const page = driver.page
    await applyPreset(browserTabs, page, 'phone')
    await page.waitFor(`document.fonts.status === 'loaded' && window.__probe.done === true`, 'loaded, fonts and probe settled')
    // Laid out 980 px wide and zoomed out to fit its content (its probe's one-line JSON is wider still).
    await expect.poll(async () => (await pinch(page)).scale, { timeout: WAIT_MS, message: 'zoomed out' }).toBeLessThan(0.5)
    // Zoomed out: the paragraph is picked where it is drawn.
    await driver.mode(true)
    let box = await hoverOutline(app, driver, page, 'p')
    await expectOutline(app, driver, page, box, 'zoomed out')
    await driver.mode(false)
    await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(false)

    // A double tap zooms into the paragraph: the pinch scale and pan change.
    const zoomedOut = await pinch(page)
    const paragraph = await rectOf(page, 'p')
    // One double tap, then wait for its zoom: the engine starts zooming some 250–300 ms after the second tap, so a
    // tap repeated while the scale still reads zoomed out pairs with the earlier ones into a second double tap,
    // which zooms back out. Another double tap is sent only after a whole second showed no zoom.
    await expect(async () => {
      await doubleTapDip(app, page.tabId, await cssToDip(app, page, { x: paragraph.x + paragraph.width / 2, y: paragraph.y + 10 }))
      await expect.poll(async () => (await pinch(page)).scale, { timeout: 1_000, message: 'the double tap zoomed in' }).toBeGreaterThan(zoomedOut.scale * 1.3)
    }).toPass({ timeout: WAIT_MS })
    // The wheel pans the zoomed-in page: the visual viewport moves inside the layout viewport, or the layout one scrolls.
    // One short turn, so the paragraph stays on screen for the pick below; it is sent again only after a whole
    // second showed no pan, since a repeated turn adds to the first once the engine's smooth scroll ends.
    const centre = await cssToDip(app, page, { x: paragraph.x + paragraph.width / 2, y: paragraph.y + 10 })
    const panned = async (): Promise<number> => (await pinch(page)).y + (await page.eval<number>('scrollY'))
    await expect(async () => {
      await page.wheel(centre.x / (await drawnScale(app, page.tabId)), centre.y / (await drawnScale(app, page.tabId)), PAN_WHEEL_DELTA)
      await expect.poll(panned, { timeout: 1_000, message: 'the zoomed-in page panned' }).toBeGreaterThan(0)
    }).toPass({ timeout: WAIT_MS })
    // The pan is a smooth scroll: wait until it ends, or Select mode would outline the paragraph where it was mid-pan.
    let lastPan = NaN
    await expect
      .poll(async () => {
        const now = await panned()
        const same = now === lastPan
        lastPan = now
        return same
      }, { timeout: WAIT_MS, intervals: [100], message: 'the pan ended' })
      .toBe(true)

    // Select mode turns touch emulation off, as Chrome's element picker does; the page may keep or drop the double tap's
    // zoom, so the pick is checked against what is drawn under the pointer in the page's state now.
    await driver.mode(true)
    await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
    test.info().annotations.push({ type: 'pinch after pick mode on', description: JSON.stringify(await pinch(page)) })
    box = await stableRect(page, 'p')
    const vvNow = await pinch(page)
    const at = { x: Math.max(box.x, vvNow.x) + 12, y: Math.max(box.y, vvNow.y) + 6 }
    box = await hoverOutline(app, driver, page, 'p', at)
    expect((await driver.highlight())!.label).toMatch(/^p /)
    await expectOutline(app, driver, page, box, 'after the double tap and the pan')
  })
})

/** Place a Phone landscape page (844 × 390) at about 0.5 – the area 422 px wide – and wait until the page answered it. */
async function landscapeAtHalf(browserTabs: { app: ElectronApplication; moveTo(id: string, r: Rect): Promise<unknown> }, page: BrowserPagePage): Promise<number> {
  const app = browserTabs.app
  const area = { ...PAGE_AREA, width: 422 }
  await browserTabs.moveTo(page.tabId, area)
  const s = Math.min(1, area.width / 844, area.height / 390)
  const view = { width: Math.floor(844 * s + 1e-9), height: Math.floor(390 * s + 1e-9) }
  const want = Math.min(view.width / 844, view.height / 390)
  await expect.poll(async () => (await placement(app, page.tabId)).view.width, { timeout: WAIT_MS }).toBe(view.width)
  await expect.poll(async () => Math.abs((await drawnScale(app, page.tabId)) - want) < 0.01, { timeout: WAIT_MS, message: `the page answered ~${want}` }).toBe(true)
  return drawnScale(app, page.tabId)
}

test.describe('#499 addition: pick geometry at Phone landscape', () => {
  test('corner taps land on their element at ~0.5', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/device/corners.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phoneLandscape')
    const scale = await landscapeAtHalf(browserTabs, page)
    expect(scale).toBeCloseTo(0.5, 1)
    for (const id of CORNERS) {
      const box = await rectOf(page, `#${id}`)
      const before = await page.eval<number>(`window.__taps[${JSON.stringify(id)}] || 0`)
      await expect
        .poll(async () => {
          await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
          return page.eval<number>(`window.__taps[${JSON.stringify(id)}] || 0`)
        }, { timeout: WAIT_MS, message: `a tap on ${id} at fit ${scale.toFixed(2)}` })
        .toBeGreaterThan(before)
    }
    const taps = await page.eval<Record<string, number>>('window.__taps')
    expect(Object.keys(taps).sort()).toEqual([...CORNERS].sort())
  })

  test('the pick outline matches each corner target within 1 px at ~0.5', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const driver = await openPicker(browserTabs, browserServers.sites.static.url('/device/corners.html'))
    const page = driver.page
    await applyPreset(browserTabs, page, 'phoneLandscape')
    const scale = await landscapeAtHalf(browserTabs, page)
    await driver.mode(true)
    await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
    for (const id of CORNERS) {
      const box = await hoverOutline(app, driver, page, `#${id}`)
      await expectOutline(app, driver, page, box, `#${id} at Phone landscape, fit ${scale.toFixed(2)}`)
    }
    await driver.mode(false)
  })
})
