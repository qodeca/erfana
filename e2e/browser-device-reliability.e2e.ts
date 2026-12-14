// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 device mode reliability and identity edges (plan § 1.4–§ 1.10, § 6):
 *
 * - A POST result: the preset applies in place, with no request.
 * - A mobile redirect (`m.app.test`) stays at Full width, which reloads it with the
 *   desktop identity; a response cached under one user agent is not served to the
 *   other on a normal navigation.
 * - A popup and a `target=_blank` tab opened from a Phone tab start at Full width
 *   with the desktop identity.
 * - Overlay scrollbars at Phone, a classic one at Full width (Linux, Windows).
 * - The first-script values equal the golden after a cross-site navigation, Back,
 *   Forward and a Reload from the crashed page; the no-viewport and safe-area rows
 *   equal the golden.
 * - Two tabs of one site: their own values; a change in A reloads not B, and
 *   resets B's per-site zoom.
 * - A device command that times out: width only, the note, and a page that still
 *   answers; a debugger detach: width only for the tab's life.
 *
 * Pages are read through the main-process hooks; condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { requestsSince, testHook, type BrowserPagePage, type DeviceProbeReading } from './pages/browser-page.page'
import { applyPreset, deviceState, expectGoldenReading, presetUserAgent, readGolden, settleInPlace } from './pages/browser-device.page'
import { cssToDip, rectOf, tapDip } from './pages/browser-device-input.page'

const WAIT_MS = 15_000

interface HookPopup {
  pageWebContentsId: number
  committedUrl: string
}

/** Tap `selector`'s centre under touch until `done` holds (a page not yet ready for hit testing drops input). */
async function tapUntil(app: ElectronApplication, page: BrowserPagePage, selector: string, done: () => Promise<boolean>, message: string): Promise<void> {
  await expect
    .poll(async () => {
      const box = await rectOf(page, selector)
      await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
      return done()
    }, { timeout: WAIT_MS, message })
    .toBe(true)
}

const now = (page: BrowserPagePage): Promise<DeviceProbeReading> => page.eval<DeviceProbeReading>('window.__deviceProbe.collect()')

test.describe('#499 device reliability', () => {
  test('a POST result: the preset applies in place, with no request', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const form = browserServers.sites.static.url('/__post-echo')
    await browserTabs.navigate(page.tabId, form)
    await page.waitForLoaded(form)
    await page.clickSelector('#send')
    await page.waitFor(`document.getElementById('posted') !== null && document.readyState === 'complete'`, 'the POST result')
    const since = Date.now()
    await browserTabs.choosePreset(page.tabId, 'phone')
    // The in-place apply's values answered and its verify matched. The identity is no signal for that: it goes
    // out before the reload (025-FR-012), so the page reports it before the start timer applies the rest.
    await settleInPlace(app, page.tabId, 'phone')
    const phoneUa = await presetUserAgent(app, 'phone')
    expect(await page.eval<string>('navigator.userAgent'), 'the device identity in place').toBe(phoneUa)
    const values = await now(page)
    expect({ screenWidth: values.screenWidth, devicePixelRatio: values.devicePixelRatio, innerWidth: values.innerWidth, maxTouchPoints: values.maxTouchPoints }).toEqual({
      screenWidth: 390,
      devicePixelRatio: 3,
      innerWidth: 390,
      maxTouchPoints: 1
    })
    expect(await page.eval<boolean>("document.getElementById('posted') !== null"), 'still the POST result').toBe(true)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path.startsWith('/__post-echo')), 'nothing re-posted or reloaded').toEqual([])
  })

  test('a mobile redirect stays at Full width, which reloads it as desktop; a cached response is not shared between user agents', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    await browserTabs.choosePreset(page.tabId, 'phone')
    const run = `rel-redirect-${Date.now()}`
    await browserTabs.navigate(page.tabId, browserServers.sites.static.url(`/__ua-redirect?run=${run}`))
    await page.waitFor(`location.hostname === 'm.app.test' && document.readyState === 'complete'`, 'redirected to m.app.test')
    const since = Date.now()
    await applyPreset(browserTabs, page, 'full')
    expect(await page.eval<string>('location.hostname'), 'Full width stays on the mobile site').toBe('m.app.test')
    const reload = requestsSince(browserServers.requests, since).filter((r) => r.path.startsWith('/device/probe.html'))
    expect(reload).toHaveLength(1)
    expect(reload[0]!.headers['user-agent']).toBe(await presetUserAgent(app, 'full'))

    // Cached for an hour with Vary: User-Agent: each identity gets its own variant on a normal navigation.
    const switchUrl = browserServers.sites.static.url(`/__ua-switch?run=${run}`)
    const variant = (): Promise<string> => page.eval<string>("document.getElementById('variant').dataset.variant")
    await browserTabs.navigate(page.tabId, switchUrl)
    await page.waitForLoaded(switchUrl)
    expect(await variant()).toBe('desktop')
    await applyPreset(browserTabs, page, 'phone')
    expect(await variant()).toBe('phone')
    await browserTabs.navigate(page.tabId, browserServers.sites.static.url('/index.html'))
    await page.waitForLoaded(browserServers.sites.static.url('/index.html'))
    await browserTabs.navigate(page.tabId, switchUrl)
    await page.waitFor("document.getElementById('variant') !== null && document.readyState === 'complete'", 'the switch page again')
    expect(await variant(), 'the phone variant, not the cached desktop one').toBe('phone')
  })

  test('a popup and a target=_blank tab opened from a Phone tab start at Full width with the desktop identity', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/popups.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const desktopUa = await presetUserAgent(app, 'full')
    const tabsBefore = (await browserTabs.tabs()).map((t) => t.tabId)

    await tapUntil(app, page, '#blank-link', async () => (await browserTabs.tabs()).length > tabsBefore.length, 'the _blank tab opened')
    const opened = (await browserTabs.tabs()).find((t) => !tabsBefore.includes(t.tabId))!
    const blank = browserTabs.page(opened.tabId)
    await blank.waitFor("location.pathname === '/popup-child.html' && document.readyState === 'complete'", 'the _blank tab loaded')
    expect(await deviceState(app, opened.tabId)).toMatchObject({ applied: 'full', mechanism: 'none' })
    expect(await blank.eval<string>('navigator.userAgent')).toBe(desktopUa)
    expect(await blank.eval<number>('navigator.maxTouchPoints')).toBe(0)

    await tapUntil(app, page, '#open-default', async () => (await testHook<HookPopup[]>(app, 'popup', 'popups')).length > 0, 'the popup opened')
    const [popup] = await testHook<HookPopup[]>(app, 'popup', 'popups')
    const inPopup = <T,>(code: string): Promise<T> => testHook<T>(app, 'popup', 'popupExec', popup!.pageWebContentsId, code)
    await expect.poll(() => inPopup<string>('document.readyState'), { timeout: WAIT_MS }).toBe('complete')
    expect(await inPopup<string>('navigator.userAgent')).toBe(desktopUa)
    expect(await inPopup<number>('navigator.maxTouchPoints')).toBe(0)
    // The opener keeps its own device.
    expect(await page.eval<string>('navigator.userAgent')).toBe(await presetUserAgent(app, 'phone'))
  })

  test('overlay scrollbars at Phone, a classic one at Full width', async ({ browserTabs, browserServers }) => {
    test.skip(process.platform === 'darwin', 'macOS draws overlay scrollbars at Full width too: there is no classic one to tell apart')
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url(`/device/overflow.html?run=rel-overflow-${Date.now()}`)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    // Read after load: at the first script the body is not built yet, so nothing overflows and no scrollbar shows.
    expect((await page.readProbe()).load?.scrollbarWidth, 'a classic scrollbar at Full width').toBeGreaterThan(0)
    await applyPreset(browserTabs, page, 'phone')
    expect((await page.readProbe()).load?.scrollbarWidth, 'an overlay scrollbar at Phone').toBe(0)
  })

  test('the first-script values equal the golden after a cross-site navigation, Back, Forward and a Reload from the crashed page', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const golden = readGolden().devices.phone
    const page = await browserTabs.open()
    const run = `rel-first-${Date.now()}`
    const onApp = browserServers.sites.static.url(`/device/probe.html?run=${run}`)
    await browserTabs.navigate(page.tabId, onApp)
    await page.waitForLoaded(onApp)
    await applyPreset(browserTabs, page, 'phone')
    const platform = await page.eval<string>('navigator.platform')
    const first = async (where: string, path: string, host: string): Promise<void> => {
      await page.waitFor(`location.hostname === ${JSON.stringify(host)} && location.pathname === ${JSON.stringify(path)} && window.__probe && window.__probe.load !== null`, where)
      // Over plain http there are no client hints: the golden's userAgentData row is the https one.
      const withoutHints = (r: DeviceProbeReading): DeviceProbeReading => ({ ...r, userAgentData: null }) as DeviceProbeReading
      expectGoldenReading(where, withoutHints((await page.readProbe()).first), withoutHints(golden.probe.first), platform)
    }
    const onOther = browserServers.sites.static.url(`/device/probe.html?run=${run}-other`).replace('://app.test', '://other.test')
    await browserTabs.navigate(page.tabId, onOther)
    await first('cross-site navigation', '/device/probe.html', 'other.test')
    await browserTabs.history(page.tabId, 'back')
    await first('Back', '/device/probe.html', 'app.test')
    await browserTabs.history(page.tabId, 'forward')
    await first('Forward', '/device/probe.html', 'other.test')
    await testHook(app, 'page', 'crash', page.tabId)
    await browserTabs.waitForState(page.tabId, { erfanaPage: 'crashed' } as never)
    await browserTabs.history(page.tabId, 'reload')
    await first('Reload from the crashed page', '/device/probe.html', 'other.test')
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', mechanism: 'device', deviceNote: null })
  })

  for (const preset of ['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const) {
    test(`${preset}: the no-viewport and safe-area rows equal the golden`, async ({ browserTabs, browserServers }) => {
      const golden = readGolden().devices[preset]
      const page = await browserTabs.open()
      await browserTabs.choosePreset(page.tabId, preset)
      const noViewport = browserServers.sites.static.url(`/device/no-viewport.html?run=rel-nv-${preset}-${Date.now()}`)
      await browserTabs.navigate(page.tabId, noViewport)
      await page.waitForLoaded(noViewport)
      const nv = (await page.readProbe()).first
      expect(nv.clientWidth).toBe(golden.noViewport.clientWidth)
      expect(nv.innerWidth).toBe(golden.noViewport.innerWidth)
      expect(nv.visualViewportScale!).toBeCloseTo(golden.noViewport.visualViewportScale, 2)
      const safe = browserServers.sites.static.url(`/device/safe-area.html?run=rel-safe-${preset}-${Date.now()}`)
      await browserTabs.navigate(page.tabId, safe)
      await page.waitForLoaded(safe)
      expect((await page.readProbe()).first.safeArea).toEqual(golden.safeArea)
    })
  }

  test('two tabs of one site keep their own values; a change in A reloads not B and resets B’s per-site zoom', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const run = `rel-two-${Date.now()}`
    const url = browserServers.sites.static.url(`/device/probe.html?run=${run}`)
    const a = await browserTabs.open()
    const b = await browserTabs.open()
    for (const page of [a, b]) {
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
    }
    await browserTabs.window.evaluate((id) => (window as unknown as { api: { browserTab: { zoom(id: string, step: string): unknown } } }).api.browserTab.zoom(id, 'in'), b.tabId)
    await browserTabs.waitForState(b.tabId, { zoomPercent: 110 } as never)
    const since = Date.now()
    await applyPreset(browserTabs, a, 'phone')
    const documents = requestsSince(browserServers.requests, since).filter((r) => r.path === `/device/probe.html?run=${run}`)
    expect(documents, 'one reload: A’s').toHaveLength(1)
    expect(documents[0]!.headers['user-agent']).toBe(await presetUserAgent(app, 'phone'))
    // Zoom is per site in Electron: B's goes to 100% with A's preset change (025-FR-012).
    await browserTabs.waitForState(b.tabId, { zoomPercent: 100 } as never)
    expect((await now(a)).screenWidth).toBe(390)
    expect((await now(b)).userAgent).toBe(await presetUserAgent(app, 'full'))
    expect((await now(b)).maxTouchPoints).toBe(0)
    expect(await deviceState(app, b.tabId)).toMatchObject({ applied: 'full', mechanism: 'none' })
  })

  test('a device command that times out: width only, the note, and the page still answers; a detach: width only for the tab’s life', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const timedOut = await browserTabs.open()
    const url = browserServers.sites.static.url(`/device/probe.html?run=rel-fault-${Date.now()}`)
    await browserTabs.navigate(timedOut.tabId, url)
    await timedOut.waitForLoaded(url)
    await testHook(app, 'device', 'fault', timedOut.tabId, 'timeout')
    await browserTabs.choosePreset(timedOut.tabId, 'phone')
    await expect.poll(async () => (await deviceState(app, timedOut.tabId)).mechanism, { timeout: WAIT_MS }).toBe('desktop-fit')
    await browserTabs.waitForState(timedOut.tabId, { deviceNote: 'widthOnly' } as never)
    // Not hung: the page answers, and a navigation completes.
    expect(await timedOut.eval<number>('1 + 1')).toBe(2)
    const next = browserServers.sites.static.url('/index.html')
    await browserTabs.navigate(timedOut.tabId, next)
    await timedOut.waitForLoaded(next)

    const detached = await browserTabs.open()
    await browserTabs.navigate(detached.tabId, url)
    await detached.waitForLoaded(url)
    await testHook(app, 'device', 'fault', detached.tabId, 'detach')
    await browserTabs.choosePreset(detached.tabId, 'phone')
    await expect.poll(async () => (await deviceState(app, detached.tabId)).mechanism, { timeout: WAIT_MS }).toBe('desktop-fit')
    // A new document does not bring the device path back: there is no session to send through.
    await browserTabs.navigate(detached.tabId, next)
    await detached.waitForLoaded(next)
    expect(await deviceState(app, detached.tabId)).toMatchObject({ mechanism: 'desktop-fit', detachedForLife: true, deviceNote: 'widthOnly' })
    await detached.waitFor('innerWidth === 390', 'the preset width only')
  })
})
