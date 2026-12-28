// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 Chrome DevTools' own device mode over Erfana's (plan § 1.5, § 1.6, M5;
 * 025-FR-013 rewritten):
 *
 * - DevTools opened and closed without its device mode changes nothing: the
 *   probe still equals the golden, and nothing reloads.
 * - DevTools' device mode on another device (Pixel 7): a send records `none`
 *   with the size the page reports, and the device as set by DevTools; on the
 *   preset's own device (iPhone 12 Pro at Phone) it records Phone.
 * - DevTools' rotate of the applied device (#499 addition, D6): iPhone 12 Pro
 *   horizontal at Phone records Phone landscape, vertical at Phone landscape
 *   records Phone width; iPad Mini horizontal at Phone landscape records
 *   `none`. After the close the toolbar's values are back.
 * - DevTools closed: within 1 s the page reports Erfana's golden values again
 *   and a click arrives as a touch.
 * - A rotation chosen while DevTools' own device mode is on (#499 addition,
 *   M-1) sends and checks nothing; DevTools' close applies the landscape
 *   values, with no "Width only" note.
 *
 * DevTools is opened and closed through the tab's own path and its device mode
 * driven by the device hook's `devTools` and `devToolsDevice`
 * (`src/main/testHooks/devToolsDriver.ts`). Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { parseContextFile } from './fixtures/browser/contextFile.parse'
import { BrowserTabPage } from './pages/browser-tab.page'
import { requestsSince, testHook, type BrowserPagePage, type DeviceProbeReading } from './pages/browser-page.page'
import { applyPreset, deviceState, expectGoldenReading, readGolden, secondRoundTrip, settleInPlace } from './pages/browser-device.page'
import { BrowserSendUi } from './pages/browser-send.page'
import { cssToDip, rectOf, sendMouse, tapDip } from './pages/browser-device-input.page'

const WAIT_MS = 15_000
const IS_POSIX = process.platform !== 'win32'

type DevToolsDevice = 'iPhone 12 Pro' | 'iPad Mini' | 'Pixel 7' | null
type DevToolsOrientation = 'vertical' | 'horizontal'

const devTools = (app: ElectronApplication, tabId: string, open: boolean): Promise<boolean> => testHook(app, 'device', 'devTools', tabId, open)
const devToolsDevice = (
  app: ElectronApplication,
  tabId: string,
  name: DevToolsDevice,
  orientation: DevToolsOrientation = 'vertical'
): Promise<{ type: string; device: string | null; orientation: string | null }> => testHook(app, 'device', 'devToolsDevice', tabId, name, orientation)

/** What the probe reports now (not at its first run). */
const current = (page: BrowserPagePage): Promise<DeviceProbeReading> => page.eval<DeviceProbeReading>('window.__deviceProbe.collect()')

async function waitDevTools(app: ElectronApplication, tabId: string, open: boolean): Promise<void> {
  await expect.poll(async () => (await deviceState(app, tabId)).devToolsOpen, { timeout: WAIT_MS, message: `DevTools ${open ? 'open' : 'closed'}` }).toBe(open)
}

async function hostPlatform(page: BrowserPagePage): Promise<string> {
  return page.eval<string>('navigator.platform')
}

test.describe('#499 DevTools device mode', () => {
  test('DevTools opened and closed without its device mode leaves the golden values and reloads nothing', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const golden = readGolden().devices.phone.probe.load
    const page = await browserTabs.open()
    await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)
    const url = browserServers.sites.static.url(`/device/probe.html?run=dt-plain-${Date.now()}`, { secure: true })
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const platform = await hostPlatform(page)
    expectGoldenReading('before DevTools', await current(page), golden, platform)

    const since = Date.now()
    // The baseline is taken once the apply is settled, so none of its sends lands while DevTools opens. Equal scales
    // alone do not say so: the page is placed, and its shrink-to-fit scale sent, only after every value answered, and
    // until then the first send's scale still equals the old one (#710). The verify runs after that placement; once it
    // answered and matched, no value is sent again either.
    await settleInPlace(app, page.tabId, 'phone')
    await expect
      .poll(async () => {
        const s = await deviceState(app, page.tabId)
        return s.sentScale === s.scale && s.answeredScale === s.sentScale
      }, { timeout: WAIT_MS, message: 'the fit is sent and answered' })
      .toBe(true)
    const sentBefore = (await secondRoundTrip(app, page)).metricsSent
    await devTools(app, page.tabId, true)
    await waitDevTools(app, page.tabId, true)
    expectGoldenReading('DevTools open', await current(page), golden, platform)
    // While DevTools is open Erfana sends no metrics.
    expect((await deviceState(app, page.tabId)).metricsSent, 'no metrics sent while DevTools is open').toBe(sentBefore)
    await devTools(app, page.tabId, false)
    await waitDevTools(app, page.tabId, false)
    // The close re-asserts once: one metrics send, no more.
    await expect.poll(async () => (await deviceState(app, page.tabId)).reassertedAt !== null, { timeout: WAIT_MS, message: 're-asserted' }).toBe(true)
    expect((await deviceState(app, page.tabId)).metricsSent, 'the close re-asserts the metrics once').toBe(sentBefore + 1)
    expectGoldenReading('DevTools closed', await current(page), golden, platform)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path.startsWith('/device/probe.html')), 'no reload').toEqual([])
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', mechanism: 'device', deviceNote: null })
  })

  test('DevTools closed after its own device mode: within 1 s Erfana’s golden values are back and a click is a touch', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const golden = readGolden().devices.phone.probe.load
    const page = await browserTabs.open()
    await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)
    const url = browserServers.sites.static.url(`/device/probe.html?run=dt-close-${Date.now()}`, { secure: true })
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const platform = await hostPlatform(page)
    await devTools(app, page.tabId, true)
    await waitDevTools(app, page.tabId, true)
    expect(await devToolsDevice(app, page.tabId, 'iPad Mini')).toEqual({ type: 'Device', device: 'iPad Mini', orientation: 'vertical' })
    await expect.poll(async () => (await current(page)).screenWidth, { timeout: WAIT_MS, message: 'DevTools took over' }).toBe(768)
    // DevTools owns the page while it is open: Erfana sent nothing back.
    expect((await current(page)).screenWidth).toBe(768)

    await devTools(app, page.tabId, false)
    await waitDevTools(app, page.tabId, false)
    // Measured in the app: from DevTools closing to the re-assert settling, free of the test's own round trips.
    await expect.poll(async () => (await deviceState(app, page.tabId)).reassertedAt !== null, { timeout: WAIT_MS, message: 're-asserted' }).toBe(true)
    const { devToolsClosedAt, reassertedAt } = await deviceState(app, page.tabId)
    expect(devToolsClosedAt, 'DevTools closing was recorded').not.toBeNull()
    expect(reassertedAt! - devToolsClosedAt!, 'the re-apply settled within 1 s of the close').toBeLessThanOrEqual(1_000)
    await expect.poll(async () => (await current(page)).screenWidth, { timeout: WAIT_MS, message: 'golden values back' }).toBe(golden.screenWidth)
    expectGoldenReading('after DevTools closed', await current(page), golden, platform)

    // A click arrives as a touch again.
    await page.eval(`(() => { const b = document.createElement('button'); b.id = 'dt-tap'; b.style.cssText = 'position:fixed;left:40px;top:120px;width:200px;height:80px'; b.addEventListener('pointerdown', (e) => { window.__dtPointer = e.pointerType }); document.body.append(b); return true })()`)
    const box = await rectOf(page, '#dt-tap')
    await expect
      .poll(async () => {
        await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
        return page.eval<string | null>('window.__dtPointer ?? null')
      }, { timeout: WAIT_MS, message: 'a tap reached the button' })
      .toBe('touch')
  })

  test('a rotation while DevTools’ device mode is on sends nothing; the close applies the landscape values, no Width-only note', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const golden = readGolden().devices.phoneLandscape.probe.load
    const page = await browserTabs.open()
    await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)
    const url = browserServers.sites.static.url(`/device/probe.html?run=dt-rotate-${Date.now()}`, { secure: true })
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const platform = await hostPlatform(page)
    await devTools(app, page.tabId, true)
    await waitDevTools(app, page.tabId, true)
    expect(await devToolsDevice(app, page.tabId, 'iPad Mini')).toEqual({ type: 'Device', device: 'iPad Mini', orientation: 'vertical' })
    await expect.poll(async () => (await current(page)).screenWidth, { timeout: WAIT_MS, message: 'DevTools took over' }).toBe(768)

    const since = Date.now()
    const sentBefore = (await secondRoundTrip(app, page)).metricsSent
    await browserTabs.choosePreset(page.tabId, 'phoneLandscape')
    await expect.poll(async () => (await deviceState(app, page.tabId)).applied, { timeout: WAIT_MS, message: 'the rotation applied as state' }).toBe('phoneLandscape')
    const open = await secondRoundTrip(app, page)
    // DevTools owns the page: no metrics, no verify of DevTools' device, so nothing counts against the profile.
    expect(open.metricsSent, 'no metrics sent while DevTools is open').toBe(sentBefore)
    expect(open.rotationsInPlace, 'no rotation sent while DevTools is open').toBe(0)
    expect(open).toMatchObject({ mechanism: 'device', deviceNote: null, fallbackReason: null })
    expect((await current(page)).screenWidth, 'DevTools still draws its own device').toBe(768)

    await devTools(app, page.tabId, false)
    await waitDevTools(app, page.tabId, false)
    await expect.poll(async () => (await deviceState(app, page.tabId)).reassertedAt !== null, { timeout: WAIT_MS, message: 're-asserted' }).toBe(true)
    await expect.poll(async () => {
      const s = await deviceState(app, page.tabId)
      return s.lastVerify?.generation === s.generation && s.lastVerify.match
    }, { timeout: WAIT_MS, message: 'the close re-asserted Phone landscape and its verify matched' }).toBe(true)
    await expect.poll(() => page.eval<number[]>('[screen.width, screen.height]'), { timeout: WAIT_MS, message: 'the landscape screen back' }).toEqual([844, 390])
    const closed = await secondRoundTrip(app, page)
    expect(closed).toMatchObject({ applied: 'phoneLandscape', pending: null, mechanism: 'device', deviceNote: null, fallbackReason: null })
    await browserTabs.waitForState(page.tabId, { widthPreset: 'phoneLandscape' })
    expect((await browserTabs.lastState(page.tabId))?.deviceNote, 'no Width-only note').toBeUndefined()
    expectGoldenReading('Phone landscape after DevTools closed', await current(page), golden, platform)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path.startsWith('/device/probe.html')), 'no reload').toEqual([])
  })

  test.describe('a send under DevTools device mode', () => {
    test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')
    test.use({ needsOsFocus: true })

    /** Toolbar preset, DevTools device and orientation, the Width preset line, the Device line, the screen size DevTools sets. */
    const rows = [
      { preset: 'phone', device: 'Pixel 7', orientation: 'vertical', expected: 'none', line: /DevTools/, screen: [412, 915] },
      { preset: 'phone', device: 'iPhone 12 Pro', orientation: 'vertical', expected: 'Phone width', line: /^iPhone 12 Pro, portrait, 390 × 844/, screen: [390, 844] },
      // #499 addition (D6): a DevTools rotate of the applied device is still that device – its partner preset.
      { preset: 'phone', device: 'iPhone 12 Pro', orientation: 'horizontal', expected: 'Phone landscape', line: /^iPhone 12 Pro, landscape, 844 × 390/, screen: [844, 390] },
      { preset: 'phoneLandscape', device: 'iPhone 12 Pro', orientation: 'vertical', expected: 'Phone width', line: /^iPhone 12 Pro, portrait, 390 × 844/, screen: [390, 844] },
      { preset: 'phoneLandscape', device: 'iPad Mini', orientation: 'horizontal', expected: 'none', line: /DevTools/, screen: [1024, 768] }
    ] as const
    for (const { preset, device, orientation, expected, line, screen } of rows) {
      test(`DevTools on ${device} ${orientation} at ${preset}: the context file records ${expected === 'none' ? 'none and the page size' : expected}`, async ({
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
        const own = { width: await page.eval<number>('screen.width'), height: await page.eval<number>('screen.height') }
        await devTools(appWithTestProject, page.tabId, true)
        await waitDevTools(appWithTestProject, page.tabId, true)
        expect(await devToolsDevice(appWithTestProject, page.tabId, device, orientation)).toMatchObject({ device, orientation })
        await expect.poll(() => page.eval<number[]>('[screen.width, screen.height]'), { timeout: WAIT_MS }).toEqual([...screen])
        // The pick goes through the context menu: DevTools owns the page's touch while it is open (Erfana sends it
        // nothing), so a hover never reaches it, but a right-click still opens the menu (probe P6). DevTools draws
        // its device at scale 1, so a CSS px is a view DIP times the pinch.
        await windowWithTestProject.bringToFront()
        const size = await page.eval<{ w: number; h: number }>('({ w: innerWidth, h: innerHeight })')
        const generation = (await deviceState(appWithTestProject, page.tabId)).generation
        const box = await rectOf(page, '#target')
        const vv = await page.eval<{ x: number; y: number; scale: number }>('({ x: visualViewport.offsetLeft, y: visualViewport.offsetTop, scale: visualViewport.scale })')
        const at = { x: (box.x + 20 - vv.x) * vv.scale, y: (box.y + box.height / 2 - vv.y) * vv.scale }
        const pageMenu = send.panel.menu('Page actions')
        await expect(async () => {
          if ((await pageMenu.count()) === 0) {
            await sendMouse(appWithTestProject, page.tabId, 'mouseDown', at, 'right')
            await sendMouse(appWithTestProject, page.tabId, 'mouseUp', at, 'right')
          }
          await expect(pageMenu).toBeVisible({ timeout: 2000 })
        }).toPass({ timeout: WAIT_MS })
        await send.panel.chooseMenuItem(pageMenu.getByRole('menuitem', { name: 'Select this element' }))
        await expect(send.pick.actions).toBeVisible({ timeout: WAIT_MS })
        const files = await send.explainAndRead(agent)
        const facts = parseContextFile(files.context).facts
        // Erfana sent nothing while DevTools was open, the pick's end included.
        expect((await deviceState(appWithTestProject, page.tabId)).generation).toBe(generation)
        expect(facts['Width preset']).toBe(expected === 'none' ? `none (page reports ${size.w} × ${size.h})` : expected)
        expect(facts['Device']).toMatch(line)
        await devTools(appWithTestProject, page.tabId, false)
        await waitDevTools(appWithTestProject, page.tabId, false)
        // The toolbar's preset is back: its own screen, the applied preset unchanged.
        await expect.poll(() => page.eval<number[]>('[screen.width, screen.height]'), { timeout: WAIT_MS }).toEqual([own.width, own.height])
        expect(await deviceState(appWithTestProject, page.tabId)).toMatchObject({ applied: preset, pending: null })
      })
    }
  })
})
