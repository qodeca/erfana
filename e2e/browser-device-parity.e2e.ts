// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 device parity: what a page, its frame, its worker and every request
 * kind report at each width preset, against the parity golden
 * (`fixtures/browser/device-parity.golden.json`, Chrome DevTools' own device
 * mode). Full width proves the rig and Erfana's desktop identity (025-FR-024);
 * Phone and Tablet, portrait and landscape, must equal the golden – including its recorded facts of
 * DevTools' device mode that differ from a phone (no client hints on
 * documents, frames, workers or WebSockets; a worker's empty brand list; a
 * cross-site frame's host screen and pixel ratio), which are asserted as
 * recorded, never "fixed" (#499 plan § 6, M2).
 *
 * Pages are read through the main-process hooks; condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { DEVICE_PROBE_REQUEST_KINDS } from './fixtures/browser/serve'
import { requestsSince, testHook, type DeviceProbe } from './pages/browser-page.page'
import {
  applyPreset,
  desktopIdentity,
  deviceState,
  expectDesktopReading,
  expectGoldenReading,
  headersWithRunningBrands,
  readGolden,
  runningChromeMajor,
  type DesktopIdentity,
  type DevicePreset,
  type GoldenDevice
} from './pages/browser-device.page'
import type { DeviceProbeReading } from './pages/browser-page.page'

type Brand = DesktopIdentity['userAgentMetadata']['brands'][number]

/**
 * The first Chromium whose device emulation reaches a cross-site frame: CL 8459645 "Propagate emulated screen info
 * to remote frames" (https://chromium-review.googlesource.com/c/chromium/src/+/8459645, Electron 46). Accepted as
 * upstream behaviour (owner 2026-12-20); an engine patch is tracked in qodeca/erfana-engine#2.
 */
const REMOTE_FRAME_EMULATION_CHROME = 160

/**
 * What the cross-site frame must report at first script and after load. The golden was recorded on a 1× display
 * before Chromium 160, where the frame keeps the host's screen and pixel ratio, so those come from this host's own
 * Full width reading. From Chromium 160 the frame reports the emulated screen, pixel ratio and orientation (the
 * golden page's), and its CSS size is the golden frame's divided by the emulated pixel ratio over the host's. Its
 * content then overflows, so after load `clientWidth` loses the frame's own measured scrollbar width (15 px on Linux).
 */
function expectedFrame(golden: GoldenDevice, host: DeviceProbeReading, loadScrollbarWidth: number): GoldenDevice['frame'] {
  const media = { ...golden.frame.first.media, orientation: host.media.orientation }
  if (runningChromeMajor() < REMOTE_FRAME_EMULATION_CHROME) {
    const hostScreen = { screenWidth: host.screenWidth, screenHeight: host.screenHeight, devicePixelRatio: host.devicePixelRatio, orientation: host.orientation }
    return { first: { ...golden.frame.first, ...hostScreen, media }, load: { ...golden.frame.load, ...hostScreen, media } }
  }
  const emulated = golden.probe.first
  const scale = host.devicePixelRatio / emulated.devicePixelRatio
  const innerWidth = Math.round(golden.frame.first.innerWidth * scale)
  const shrunk = {
    screenWidth: emulated.screenWidth,
    screenHeight: emulated.screenHeight,
    devicePixelRatio: emulated.devicePixelRatio,
    orientation: emulated.orientation,
    orientationAngle: emulated.orientationAngle,
    innerWidth,
    innerHeight: Math.round(golden.frame.first.innerHeight * scale),
    media
  }
  return {
    first: { ...golden.frame.first, ...shrunk, clientWidth: innerWidth },
    load: { ...golden.frame.load, ...shrunk, clientWidth: innerWidth - loadScrollbarWidth, scrollbarWidth: loadScrollbarWidth }
  }
}

/** The request kinds Chromium sends client hints on in a secure page (the parity golden: subresources and `fetch`, not navigations, workers or WebSockets). */
const HINTED_KINDS = ['script', 'stylesheet', 'image', 'fetch'] as const

/** The `Sec-CH-UA` value for `brands`, as Chromium writes it. */
function secChUa(brands: readonly Brand[]): string {
  return brands.map((b) => `"${b.brand}";v="${b.version}"`).join(', ')
}

test.describe('#499 device parity', () => {
  test('Full width probe equals the desktop identity on every request kind', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    expect(await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)
    const desktop = await desktopIdentity(app)
    expect(desktop.userAgentMetadata.mobile).toBe(false)

    const run = `m1-full-${test.info().repeatEachIndex}-${Date.now()}`
    const url = browserServers.sites.static.url(`/device/probe.html?run=${run}`, { secure: true })
    const since = Date.now()
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const probe = await page.readProbe()

    // What the page, its cross-site frame and its worker report.
    expectDesktopReading('page, first script', probe.first, desktop)
    expectDesktopReading('page, after load', probe.load, desktop)
    const frame = probe.kinds?.frame
    expect(frame, 'the other.test frame reported').toBeTruthy()
    expectDesktopReading('frame, first script', frame!.first, desktop)
    expectDesktopReading('frame, after load', frame!.load, desktop)
    const worker = probe.kinds?.worker
    expect(worker?.userAgent, 'dedicated worker: navigator.userAgent').toBe(desktop.userAgent)
    expect(worker?.userAgentData, 'dedicated worker: navigator.userAgentData').toMatchObject({ mobile: false, platform: desktop.userAgentMetadata.platform })

    // What every request kind carried, from the fixture servers' identity-header log
    // (one set of servers per worker, so the time window holds this test's requests only).
    const requests = requestsSince(browserServers.requests, since)
    expect(requests.some((r) => r.path === `/device/probe.html?run=${run}`), 'the document of this run').toBe(true)
    for (const [kind, matches] of Object.entries(DEVICE_PROBE_REQUEST_KINDS)) {
      const request = requests.find((r) => matches(r.path))
      expect(request, `a ${kind} request`).toBeTruthy()
      if (kind === 'websocket') expect(request!.websocket, 'logged as a WebSocket handshake').toBe(true)
      const headers = request!.headers
      expect(headers['user-agent'], `${kind}: User-Agent`).toBe(desktop.userAgent)
      const hinted = (HINTED_KINDS as readonly string[]).includes(kind)
      if (hinted || headers['sec-ch-ua'] !== undefined) expect(headers['sec-ch-ua'], `${kind}: Sec-CH-UA`).toBe(secChUa(desktop.userAgentMetadata.brands))
      if (hinted || headers['sec-ch-ua-mobile'] !== undefined) expect(headers['sec-ch-ua-mobile'], `${kind}: Sec-CH-UA-Mobile`).toBe('?0')
      if (hinted || headers['sec-ch-ua-platform'] !== undefined) {
        expect(headers['sec-ch-ua-platform'], `${kind}: Sec-CH-UA-Platform`).toBe(JSON.stringify(desktop.userAgentMetadata.platform))
      }
      expect(Object.keys(headers).every((name) => name === 'user-agent' || name.startsWith('sec-ch-ua')), `${kind}: the log keeps identity headers only`).toBe(true)
    }
  })

  for (const preset of ['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const satisfies readonly DevicePreset[]) {
    test(`${preset}: probe equals the golden at first script and after load, frame and worker included`, async ({ browserTabs, browserServers }) => {
      const app = browserTabs.app
      const golden = readGolden().devices[preset]
      const page = await browserTabs.open()
      await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)
      const run = `m2-${preset}-${Date.now()}`
      const url = browserServers.sites.static.url(`/device/probe.html?run=${run}`, { secure: true })
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
      const host = (await page.readProbe()).first

      const since = Date.now()
      await applyPreset(browserTabs, page, preset)
      expect(await deviceState(app, page.tabId)).toMatchObject({ applied: preset, mechanism: 'device', deviceNote: null })
      const probe: DeviceProbe = await page.readProbe()
      expectGoldenReading('page, first script', probe.first, golden.probe.first, host.platform)
      expectGoldenReading('page, after load', probe.load, golden.probe.load, host.platform)
      // A cross-site frame under DevTools' device mode: the host's screen before Chromium 160, the emulated one after.
      const frame = probe.kinds!.frame!
      expect(frame.load.scrollbarWidth, 'frame, after load: the scrollbar leaves some content width').toBeLessThan(frame.load.innerWidth)
      const want = expectedFrame(golden, host, frame.load.scrollbarWidth)
      expectGoldenReading('frame, first script', frame.first, want.first, host.platform)
      expectGoldenReading('frame, after load', frame.load, want.load, host.platform)
      expect(probe.kinds!.worker, 'dedicated worker').toMatchObject(golden.worker)

      // Every request kind of the reload carries exactly the golden's identity headers, client-hint brands the running Chromium's.
      const requests = requestsSince(browserServers.requests, since)
      for (const [kind, matches] of Object.entries(DEVICE_PROBE_REQUEST_KINDS)) {
        const request = requests.find((r) => matches(r.path))
        expect(request, `a ${kind} request after the preset`).toBeTruthy()
        expect(request!.headers, `${kind} headers`).toEqual(headersWithRunningBrands(`${kind} headers`, golden.headers[kind]))
      }
    })
  }
})
