// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 touch and pick at Phone and Tablet (plan § 1.9, § 3, M4):
 *
 * - **Touch**: a click becomes a tap – pointer, touch, then the compatibility
 *   mouse events and the click, in Chrome's order, `pointerType` touch; a mouse
 *   move with no button reaches no `mouseover` (a sentinel proves it, with
 *   Full width as the positive control); the wheel scrolls; typing is unchanged.
 * - **Drag**: a drag scrolls the page and selects no text.
 * - **Pick**: Select mode turns touch off as Chrome's element picker does, so a
 *   move is hover; Esc gives touch back, with the golden's touch values.
 * - **Frames**: a cross-site frame (`other.test`, its own process) reports the
 *   golden's touch values and a pick inside it works (025-FR-029).
 * - **Rotation** (#499 addition): after Phone → Phone landscape in place a
 *   click is still a tap and `maxTouchPoints` stays 1 – touch is not re-sent.
 * - **Capture**: the screenshot is the device's size × its pixel ratio (1170 px
 *   wide at Phone, 2532 at Phone landscape, 1536 at Tablet, 2048 at Tablet
 *   landscape, ±1) whatever the fit scale, and the context
 *   file names the device, the page's own pixel ratio and the image scale; when
 *   the device-size screenshot takes over 3 s (the `screenshotTimeout` fault)
 *   the send completes with the view-size image (025-AC-034). On Linux (xvfb)
 *   `Page.captureScreenshot` never answers under device mode – a documented
 *   limit (owner decision 2026-12-13) – so there the capture asserts the
 *   view-size image, its image scale, and the context file still naming the device.
 *
 * Input goes through main-side `sendInputEvent` (S-27): a tap is a press and a
 * release sent apart, as a hand makes them. Condition-based waits only.
 */
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import sharp from 'sharp'
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { imageScaleOf, parseContextFile } from './fixtures/browser/contextFile.parse'
import { BrowserTabPage } from './pages/browser-tab.page'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { applyPreset, deviceState, emulatesTouch, expectGoldenTouch, goldenWithTouch, readGolden, settleInPlace } from './pages/browser-device.page'
import { openPicker } from './pages/browser-pick.page'
import { BrowserSendUi } from './pages/browser-send.page'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { cssToDip, dragDip, rectOf } from './pages/browser-device-input.page'

const WAIT_MS = 15_000
const IS_POSIX = process.platform !== 'win32'
/** Linux keeps the view-size image under device mode: `Page.captureScreenshot` never answers there (documented limit). */
const IS_LINUX = process.platform === 'linux'

/** The `Viewport` fact's width: `390 × 844 CSS px` → 390. */
function viewportWidthOf(facts: Readonly<Record<string, string>>): number {
  const match = /^([0-9.]+) × [0-9.]+ CSS px$/.exec(facts['Viewport'] ?? '')
  if (match === null) throw new Error(`no viewport in the context file: ${facts['Viewport'] ?? 'missing'}`)
  return Number(match[1])
}

interface TouchLog {
  events: Array<{ type: string; pointerType: string; target: string }>
  sentinelOver: number
  stripScrolls: number
}

const touchLog = (page: BrowserPagePage): Promise<TouchLog> => page.eval<TouchLog>('JSON.parse(JSON.stringify(window.__touchLog))')
const clearLog = (page: BrowserPagePage): Promise<unknown> => page.eval('window.__touchLog.clear(), true')

/** View DIP per page CSS px now: the page zoom times the scale the page answered. */
async function viewScale(app: ElectronApplication, page: BrowserPagePage): Promise<number> {
  const state = await deviceState(app, page.tabId)
  const answered = state.answeredScale ?? 1
  return answered * (await testHook<number>(app, 'page', 'zoomFactor', page.tabId))
}

/** One left-button event at page CSS px `at`, or a move with no button. */
async function mouse(app: ElectronApplication, page: BrowserPagePage, type: 'mouseDown' | 'mouseUp' | 'mouseMove', at: { x: number; y: number }): Promise<void> {
  const scale = await viewScale(app, page)
  await app.evaluate(
    async ({ webContents }, [id, point, kind]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: { browser?: { tabs(): Promise<Array<{ tabId: string; webContentsId: number }>> } } }).__erfanaTestHooks
      const entry = (await hooks?.browser?.tabs())?.find((t) => t.tabId === id)
      const contents = entry === undefined ? undefined : webContents.fromId(entry.webContentsId)
      if (contents === undefined) throw new Error(`No browser tab ${id}`)
      const base = { x: Math.round(point.x), y: Math.round(point.y) }
      if (kind === 'mouseMove') contents.sendInputEvent({ type: 'mouseMove', ...base })
      else contents.sendInputEvent({ type: kind as 'mouseDown', ...base, button: 'left', clickCount: 1 })
    },
    [page.tabId, { x: at.x * scale, y: at.y * scale }, type] as const
  )
}

async function tap(app: ElectronApplication, page: BrowserPagePage, at: { x: number; y: number }): Promise<void> {
  await mouse(app, page, 'mouseDown', at)
  await mouse(app, page, 'mouseUp', at)
}

async function centre(page: BrowserPagePage, selector: string): Promise<{ x: number; y: number }> {
  return page.eval<{ x: number; y: number }>(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
  )
}

/** The event types of `log` that are in `kinds`, in order. */
const only = (log: TouchLog, kinds: readonly string[]): string[] => log.events.filter((e) => kinds.includes(e.type)).map((e) => e.type)
const SEQUENCE = ['pointerdown', 'touchstart', 'pointerup', 'pointercancel', 'touchend', 'click']
/** One whole tap in Chrome's order, as `only(log, SEQUENCE)` reads it. */
const ONE_TAP = ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click']

/**
 * How long one ready tap waits for its own whole tap (through its `click`) before another is sent: longer than
 * Chromium's double-tap window, so two ready taps are never one double tap.
 */
const TAP_SETTLE_MS = 1_000

/**
 * Wait until the page takes touch input: Chromium drops input that reaches a view before it is ready for hit
 * testing (seen right after a load), and under touch a mouse move reaches nothing, so a tap on the page's own
 * text is sent until the page logs one – no fixed wait decides, a tap only bounds how long it waits for itself.
 * Each tap waits for its own tap before the next is sent: taps re-sent at the poll's pace (100 ms apart) were a
 * double tap, which zoomed the page to 1.2, so every later point – mapped at the page's own scale – landed above
 * its target (seen on Linux: a hover meant for `#sentinel` reached `#target`).
 *
 * The wait is for the tap's `click`, not its `touchstart`: the click comes last, after the release, so a wait
 * that ended at the `touchstart` cleared the log while the click was still on its way, and it then landed ahead
 * of the test's own tap (seen on Linux: `click, pointerdown, touchstart, …`). Each attempt starts from a cleared
 * log and needs exactly one whole tap, so an earlier attempt's late events cannot pass for this one's; input
 * reaches the page in order, so once this tap's click is logged nothing earlier is still pending. The log is
 * cleared after.
 */
async function waitForTouchReady(app: ElectronApplication, page: BrowserPagePage): Promise<void> {
  await expect(async () => {
    await clearLog(page)
    await tap(app, page, { x: 5, y: 5 })
    await expect.poll(async () => only(await touchLog(page), SEQUENCE), { timeout: TAP_SETTLE_MS }).toEqual(ONE_TAP)
  }, 'page takes touch input').toPass({ timeout: WAIT_MS })
  expect(await page.eval<number>('visualViewport.scale'), 'the ready taps did not zoom the page').toBe(1)
  await clearLog(page)
}

test.describe('#499 touch and pick at Phone and Tablet', () => {
  test('touch: a click is a tap in Chrome’s order; no hover without a button; the wheel scrolls; typing is unchanged', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/device/touch-log.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    // The placed scale answered: until then a trailing scale send can land between reading the scale and the tap,
    // so the tap would be mapped with the old scale and land below its target.
    await expect
      .poll(async () => {
        const state = await deviceState(app, page.tabId)
        return state.answeredScale !== null && state.answeredScale === state.scale
      }, { timeout: WAIT_MS, message: 'the placed scale is the one the page answered' })
      .toBe(true)
    await waitForTouchReady(app, page)

    await clearLog(page)
    await tap(app, page, await centre(page, '#target'))
    await expect.poll(async () => only(await touchLog(page), SEQUENCE), { timeout: WAIT_MS }).toEqual(['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click'])
    const log = await touchLog(page)
    expect(log.events.filter((e) => e.type.startsWith('pointer') && e.type !== 'pointerover' && e.type !== 'pointerenter' && e.type !== 'pointerout' && e.type !== 'pointerleave').map((e) => e.pointerType)).toEqual(['touch', 'touch'])
    expect(log.events.find((e) => e.type === 'click')?.target).toBe('target')

    // A move with no button down: no hover reaches the page.
    await clearLog(page)
    const sentinel = await centre(page, '#sentinel')
    await mouse(app, page, 'mouseMove', { x: sentinel.x - 20, y: sentinel.y })
    await mouse(app, page, 'mouseMove', sentinel)
    // A later tap is the condition that the moves were handled before it (input is in order).
    await tap(app, page, await centre(page, '#target'))
    await expect.poll(async () => only(await touchLog(page), ['click']), { timeout: WAIT_MS }).toEqual(['click'])
    expect((await touchLog(page)).sentinelOver).toBe(0)

    // The wheel still scrolls.
    const strip = await centre(page, '#strip')
    await expect
      .poll(async () => {
        await page.wheel(strip.x, strip.y, 200)
        return page.eval<number>("document.getElementById('strip').scrollTop")
      }, { timeout: WAIT_MS, message: 'the wheel scrolls the strip' })
      .toBeGreaterThan(0)

    // Typing is unchanged.
    await tap(app, page, await centre(page, '#field'))
    await expect.poll(() => page.eval<string>('document.activeElement && document.activeElement.id'), { timeout: WAIT_MS }).toBe('field')
    await testHook(app, 'browser', 'type', page.tabId, 'abc')
    await expect.poll(() => page.eval<string>("document.getElementById('field').value"), { timeout: WAIT_MS }).toBe('abc')

    // The positive control: at Full width the same moves do reach the sentinel.
    await applyPreset(browserTabs, page, 'full')
    await page.waitForInputReady()
    const full = await centre(page, '#sentinel')
    await mouse(app, page, 'mouseMove', { x: full.x - 20, y: full.y })
    await mouse(app, page, 'mouseMove', full)
    await expect.poll(async () => (await touchLog(page)).sentinelOver, { timeout: WAIT_MS }).toBeGreaterThan(0)
  })

  test('after a rotation in place a click is still a tap, with one touch point (touch is not sent again)', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/device/touch-log.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const before = (await deviceState(app, page.tabId)).rotationsInPlace
    await applyPreset(browserTabs, page, 'phoneLandscape')
    await settleInPlace(app, page.tabId, 'phoneLandscape')
    const turned = await deviceState(app, page.tabId)
    expect(turned.rotationsInPlace, `turned in place: ${JSON.stringify(turned)}`).toBe(before + 1)
    await expect
      .poll(async () => {
        const state = await deviceState(app, page.tabId)
        return state.answeredScale !== null && state.answeredScale === state.scale
      }, { timeout: WAIT_MS, message: 'the placed scale is the one the page answered' })
      .toBe(true)
    expect(await page.eval<number[]>('[screen.width, screen.height, navigator.maxTouchPoints]')).toEqual([844, 390, 1])
    await waitForTouchReady(app, page)
    await clearLog(page)
    await tap(app, page, await centre(page, '#target'))
    await expect.poll(async () => only(await touchLog(page), SEQUENCE), { timeout: WAIT_MS }).toEqual(['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click'])
    expect((await touchLog(page)).events.find((e) => e.type === 'click')?.target).toBe('target')
  })

  test('Select mode turns touch off, as Chrome’s element picker does, and Esc gives it back', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const url = browserServers.sites.static.url('/device/touch-log.html')
    const driver = await openPicker(browserTabs, url)
    const page = driver.page
    await applyPreset(browserTabs, page, 'phone')
    await waitForTouchReady(app, page)
    expect(await deviceState(app, page.tabId)).toMatchObject({ touchSuspended: false })

    await driver.mode(true)
    await expect.poll(async () => (await driver.state()).active, { timeout: WAIT_MS }).toBe(true)
    await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
    // A move is hover again: the page sees mouse moves, then the sentinel its mouseover.
    await page.waitForInputReady()
    await clearLog(page)
    const sentinel = await centre(page, '#sentinel')
    await driver.move(Math.round(sentinel.x - 20), Math.round(sentinel.y))
    await driver.move(Math.round(sentinel.x), Math.round(sentinel.y))
    await expect.poll(async () => (await touchLog(page)).sentinelOver, { timeout: WAIT_MS }).toBeGreaterThan(0)

    await driver.key('Escape')
    await expect.poll(async () => (await driver.state()).active, { timeout: WAIT_MS }).toBe(false)
    await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(false)
    await clearLog(page)
    await tap(app, page, await centre(page, '#target'))
    await expect.poll(async () => only(await touchLog(page), SEQUENCE), { timeout: WAIT_MS }).toEqual(['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click'])
    await expectGoldenTouch(app, page, 'phone', 'after Esc')
  })

  test('a drag at Phone scrolls the page and selects no text', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url(`/device/overflow.html?run=tp-drag-${Date.now()}`)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    // From the paragraph's text upwards: a mouse drag would select it; a touch drag scrolls instead.
    await expect
      .poll(async () => {
        const text = await rectOf(page, 'p')
        const from = await cssToDip(app, page, { x: text.x + 40, y: text.y + text.height / 2 })
        await dragDip(app, page.tabId, from, { x: from.x, y: Math.max(4, from.y - 150) })
        // The probe's one-line JSON makes the page wider than the device, so it is zoomed out and its layout
        // viewport holds the whole document: the drag pans the visual viewport (measured) – either way it scrolls.
        return page.eval<number>('scrollY + visualViewport.offsetTop')
      }, { timeout: WAIT_MS, message: 'the drag scrolled the page' })
      .toBeGreaterThan(0)
    expect(await page.eval<string>('String(getSelection())'), 'no text selected').toBe('')
    expect(await page.eval<string>('getSelection().type'), 'no selection, not even a caret range').not.toBe('Range')
  })

  test.describe('in a cross-site frame', () => {
    test.use({ needsOsFocus: true })

    test('at Phone the other.test frame takes touch, and a pick inside it works', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
      // C3 (stock Electron of the lock's line, engine plan T4) has not got the E13 fix.
      test.fail(!!process.env.ERFANA_E2E_STOCK_ELECTRON, 'E13: stock Chromium 160 sizes a cross-site frame at the emulated ratio (100 × 50 at 3); only the own build carries the fix')
      const app = appWithTestProject
      const flow = await PickFlow.open(app, windowWithTestProject)
      await flow.load(browserServers.sites.static.url(`/device/probe.html?run=tp-frame-${Date.now()}`))
      const page = await flow.panel.page()
      const tabs = new BrowserTabPage(app, windowWithTestProject)
      await tabs.installRecorder()
      await applyPreset(tabs, page, 'phone')
      await page.readProbe()
      const frameUrl = 'probe-frame.html'
      await page.eval("document.getElementById('frame').scrollIntoView({ block: 'center' }); 0")
      // The frame's paragraph in top-level CSS px: the frame's content box plus the paragraph in it.
      const paragraph = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
        const frame = await page.eval<{ x: number; y: number }>(
          "(() => { const f = document.getElementById('frame'); const r = f.getBoundingClientRect(); return { x: r.x + f.clientLeft, y: r.y + f.clientTop } })()"
        )
        const inner = await flow.frameEval<{ x: number; y: number; width: number; height: number }>(
          frameUrl,
          "(() => { const r = document.querySelector('p').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()"
        )
        return { x: frame.x + inner.x, y: frame.y + inner.y, width: inner.width, height: inner.height }
      }
      expect(await flow.frameEval<string>(frameUrl, 'location.hostname'), 'the frame is cross-site').toBe('other.test')
      // The frame lays out at its own box, as on stock: a 300 × 150 <iframe> is 300 × 150 CSS px inside, not that
      // box divided by the emulated pixel ratio (engine plan E13: on Chromium 160 the frame got 100 × 50 at ratio 3).
      const frameGolden = readGolden().devices.phone.frame.load
      expect(await flow.frameEval<number[]>(frameUrl, '[innerWidth, innerHeight, devicePixelRatio]'), 'the frame keeps its box size').toEqual([
        frameGolden.innerWidth,
        frameGolden.innerHeight,
        frameGolden.devicePixelRatio
      ])
      // The frame takes touch as the page does: its own probe reports the golden's touch values – or none, on a page
      // host that emulates no touch yet. A tap is not sent into it here:
      // `webContents.sendInputEvent` goes to the top frame's widget and is not routed into an out-of-process
      // frame – measured at Full width too, where a click lands on the <iframe> element in the parent document.
      const golden = goldenWithTouch(readGolden().devices.phone.frame.load, await emulatesTouch(app, page.tabId))
      const frameProbe = (await page.readProbe()).kinds!.frame!.load
      expect({ maxTouchPoints: frameProbe.maxTouchPoints, ontouchstart: frameProbe.ontouchstart, pointer: frameProbe.media.pointer, hover: frameProbe.media.hover }).toEqual({
        maxTouchPoints: golden.maxTouchPoints,
        ontouchstart: golden.ontouchstart,
        pointer: golden.media.pointer,
        hover: golden.media.hover
      })

      await flow.pickKey()
      await flow.waitForActive(true)
      await expect
        .poll(async () => {
          const p = await paragraph()
          const at = await cssToDip(app, page, { x: p.x + 10, y: p.y + Math.min(p.height / 2, 8) })
          await flow.move(at.x, at.y)
          return flow.highlightLabel()
        }, { timeout: PICK_WAIT_MS, message: "the highlight on the frame's paragraph" })
        .toMatch(/^p /)
      // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
      await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
      await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
      await expect(flow.actions).toHaveAccessibleName(/^p, /)
      await flow.pressInMenu('Escape')
      await expect(flow.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
    })
  })

  test.describe('the capture', () => {
    test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')
    test.use({ needsOsFocus: true })

    const RECORD_NAME = { phone: 'Phone width', phoneLandscape: 'Phone landscape', tablet: 'Tablet width', tabletLandscape: 'Tablet landscape' } as const
    for (const [preset, width, name, ratio] of [
      ['phone', 1170, 'iPhone 12 Pro, portrait, 390 × 844', 3],
      ['phoneLandscape', 2532, 'iPhone 12 Pro, landscape, 844 × 390', 3],
      ['tablet', 1536, 'iPad Mini, portrait, 768 × 1024', 2],
      ['tabletLandscape', 2048, 'iPad Mini, landscape, 1024 × 768', 2]
    ] as const) {
      const what = IS_LINUX
        ? `at ${preset} on Linux the capture keeps the view-size image (documented limit), and the context file names the device`
        : `at ${preset} the screenshot is the device size × its pixel ratio (${width} px wide), and the context file names the device`
      test(what, async ({
        appWithTestProject,
        windowWithTestProject,
        browserServers,
        testProject
      }) => {
        const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
        const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
        const url = browserServers.sites.static.url('/device/touch-log.html')
        await send.load(url)
        const page = await send.panel.page()
        const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
        await tabs.installRecorder()
        await applyPreset(tabs, page, preset)
        // The page is drawn shrunk to fit the panel: the image is still at the device's size.
        await expect.poll(async () => (await deviceState(appWithTestProject, page.tabId)).sentScale ?? 1, { timeout: WAIT_MS }).toBeLessThan(1)

        // Select mode first: touch goes off, so the page takes mouse moves again.
        await send.pick.pickButton.click()
        await expect.poll(async () => (await deviceState(appWithTestProject, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
        // Where the violet label is a row above the page (plan M5, the menu layer off) it shortens the page, and the
        // fit shrinks the drawn view with it: settle first, so the size read is the one the capture sees.
        await send.pick.settle()
        // Linux, and a `<webview>` page (engine plan A5: an element cannot be held out of the window while the
        // device-size image is taken): the view-size image is the drawn view at the screen's scale. Read before the pick, while the
        // page view is placed (the menu's still takes it out).
        const inElement = await appWithTestProject.evaluate(({ webContents }, id) => webContents.fromId(id)?.getType() === 'webview', (await send.panel.hookTab()).webContentsId)
        const viewSize = IS_LINUX || inElement
          ? {
              view: (await testHook<{ view: { width: number } }>(appWithTestProject, 'page', 'placement', page.tabId)).view.width,
              screenScale: await appWithTestProject.evaluate(({ BrowserWindow, screen }) => screen.getDisplayMatching(BrowserWindow.getAllWindows()[0]!.getBounds()).scaleFactor)
            }
          : null
        await page.waitForInputReady()
        await send.pickAt('#target')
        // Touch is off while the Select menu is open.
        const files = await send.explainAndRead(agent)
        const parsed = parseContextFile(files.context)
        const touch = await emulatesTouch(appWithTestProject, page.tabId)
        expect(parsed.facts['Width preset']).toBe(RECORD_NAME[preset])
        expect(parsed.facts['Device']).toBe(`${name}, pixel ratio ${ratio}, mobile user agent, ${touch ? 'touch' : 'no touch'}`)
        expect(Number(parsed.facts['Device pixel ratio'])).toBe(ratio)
        const shot = await sharp(await fs.readFile(path.join(send.projectRoot, files.screenshotPath))).metadata()
        const crop = await sharp(await fs.readFile(path.join(send.projectRoot, files.cropPath))).metadata()
        if (viewSize === null) {
          expect(imageScaleOf(parsed.facts)).toBeCloseTo(ratio, 1)
          expect(Math.abs((shot.width ?? 0) - width)).toBeLessThanOrEqual(1)
          // The crop is at the same ratio: the element's 200 CSS px plus 24 a side.
          expect(Math.abs((crop.width ?? 0) - (200 + 24) * ratio)).toBeLessThanOrEqual(ratio + 1)
        } else {
          // The view-size image: the drawn view's width at the screen's scale – never the device's size.
          const viewWidth = viewSize.view * viewSize.screenScale
          expect(Math.abs((shot.width ?? 0) - viewWidth), `view-size width (${shot.width} vs ${viewSize.view} × ${viewSize.screenScale})`).toBeLessThanOrEqual(2)
          expect(shot.width).toBeLessThan(width - 1)
          // Its image scale is measured from that image: image px per layout CSS px, below the device's ratio.
          const viewport = viewportWidthOf(parsed.facts)
          const scale = imageScaleOf(parsed.facts)
          expect(Math.abs(scale - (shot.width ?? 0) / viewport), `image scale ${scale} (image ${shot.width} px, viewport ${viewport} CSS px)`).toBeLessThanOrEqual(0.01)
          expect(scale).toBeLessThan(ratio)
          // The crop is at that scale: the element's 200 CSS px plus 24 a side.
          expect(Math.abs((crop.width ?? 0) - (200 + 24) * scale)).toBeLessThanOrEqual(scale + 1)
        }
        // A send does not end Select mode (025-FR-032), so touch stays off (025-FR-025); turning the mode off
        // gives it back.
        await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'true')
        expect((await deviceState(appWithTestProject, page.tabId)).touchSuspended).toBe(true)
        await send.pick.pickButton.click()
        await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'false', { timeout: WAIT_MS })
        await expect.poll(async () => (await deviceState(appWithTestProject, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(false)
      })
    }

    test('when the device-size screenshot takes over 3 s (fault hook), the send completes with the view-size image', async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const app = appWithTestProject
      const send = await BrowserSendUi.open(app, windowWithTestProject, testProject.path)
      const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.load(browserServers.sites.static.url('/device/touch-log.html'))
      const page = await send.panel.page()
      const tabs = new BrowserTabPage(app, windowWithTestProject)
      await tabs.installRecorder()
      await applyPreset(tabs, page, 'phone')
      expect(await testHook<boolean>(app, 'device', 'fault', page.tabId, 'screenshotTimeout')).toBe(true)
      await send.pick.pickButton.click()
      await expect.poll(async () => (await deviceState(app, page.tabId)).touchSuspended, { timeout: WAIT_MS }).toBe(true)
      // A label row above the page (plan M5) shrinks the fitted view: read its size once Select mode has settled,
      // and before the pick – while the menu's still shows, the page view has no placement.
      await send.pick.settle()
      const placed = await testHook<{ view: { width: number } }>(app, 'page', 'placement', page.tabId)
      const screenScale = await app.evaluate(({ BrowserWindow, screen }) => screen.getDisplayMatching(BrowserWindow.getAllWindows()[0]!.getBounds()).scaleFactor)
      await page.waitForInputReady()
      await send.pickAt('#target')
      const files = await send.explainAndRead(agent)
      const parsed = parseContextFile(files.context)
      expect(parsed.facts['Width preset']).toBe('Phone width')
      const shot = await sharp(await fs.readFile(path.join(send.projectRoot, files.screenshotPath))).metadata()
      // The view-size image: the drawn view's width at the screen's scale – never the device's 1170 px.
      expect(Math.abs((shot.width ?? 0) - placed.view.width * screenScale), `view-size width (${shot.width} vs ${placed.view.width} × ${screenScale})`).toBeLessThanOrEqual(2)
      expect(shot.width).toBeLessThan(1169)
      expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', mechanism: 'device' })
    })
  })
})
