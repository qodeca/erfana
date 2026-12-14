// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 device identity (plan § 6, M2): a preset change reloads the page once
 * with the new identity, rapid changes coalesce into that one reload, choosing
 * the applied preset does nothing, the leave-page prompt applies (Stay keeps
 * the preset, Leave reloads with it), an empty tab's first page carries the
 * identity on every request, Full width restores the desktop identity, Back
 * loads fresh with the current preset (no back/forward cache, probe P10), a
 * preset change resets the per-site zoom, tabs keep their own presets, and the
 * worker rule of probe P8 holds – a limit, asserted, not fixed: a dedicated
 * worker is the tab's, a service worker's requests follow the last tab that
 * sent an identity, and a shared worker – and a service worker's own
 * `navigator` – report the process's default user agent.
 *
 * Tablet reloads once with the iPad user agent and gets the server's iPad page,
 * and Full width → Phone landscape → Phone → Tablet landscape → Phone reloads
 * once per identity change, each with its own user agent, and not at all for
 * the rotation (`/__ua-switch`, #499 addition).
 *
 * Pages are read through the main-process hooks; condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { DEVICE_PROBE_REQUEST_KINDS } from './fixtures/browser/serve'
import { requestsSince, testHook } from './pages/browser-page.page'
import { applyPreset, deviceState, presetUserAgent, readGolden, secondRoundTrip, settleInPlace } from './pages/browser-device.page'

const WAIT_MS = 15_000

type Rec = Record<string, unknown>

interface StripRecorder {
  __devStrip?: Rec[]
  api: { browserTab: Record<string, (...args: unknown[]) => unknown> }
}

/** Record strip events in Erfana's window. Idempotent. */
async function recordStrip(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as StripRecorder
    if (w.__devStrip) return
    const rows: Rec[] = []
    w.__devStrip = rows
    w.api.browserTab['onStrip']!((e: Rec) => rows.push(e))
  })
}

/** The newest leave-page row added for `tabId` after `skip` strip events, once it shows. */
async function leaveRow(window: Page, tabId: string, skip: number): Promise<Rec> {
  const find = async (): Promise<Rec | undefined> => {
    const rows = await window.evaluate(() => (window as unknown as StripRecorder).__devStrip ?? [])
    const added = rows.slice(skip).filter((e) => e['tabId'] === tabId && e['op'] === 'add' && (e['row'] as Rec)['kind'] === 'leavePage')
    return added.at(-1)?.['row'] as Rec | undefined
  }
  await expect.poll(async () => (await find()) !== undefined, { timeout: WAIT_MS, message: 'the leave-page row' }).toBe(true)
  return (await find())!
}

function stripLength(window: Page): Promise<number> {
  return window.evaluate(() => ((window as unknown as StripRecorder).__devStrip ?? []).length)
}

function bridge(window: Page, method: string, ...args: unknown[]): Promise<unknown> {
  return window.evaluate(
    ([name, callArgs]) => (window as unknown as StripRecorder).api.browserTab[name as string]!(...(callArgs as unknown[])),
    [method, args] as const
  )
}

const advance = (app: ElectronApplication, ms: number): Promise<void> => testHook(app, 'clock', 'advance', ms)

test.describe('#499 device identity', () => {
  test('a preset change reloads once; rapid changes coalesce; the applied preset is a no-op', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const window = browserTabs.window
    await recordStrip(window)
    const page = await browserTabs.open()
    const run = `id-reload-${Date.now()}`
    const requestsTo = (path: string, since: number) => requestsSince(browserServers.requests, since).filter((r) => r.path === path)

    // Tablet → Full → Tablet before the reload starts: one reload, the last choice wins. The window is made
    // deterministic with a leave prompt, which holds the reload: on a page without a `beforeunload` handler
    // Chromium starts a reload inside `reloadIgnoringCache()`, so there is no window to join and back-to-back
    // choices supersede one another – how many of their requests reach the server then depends only on the
    // gap between them (≤ 1 ms: one, ≥ 5 ms: three), which is no test.
    const dialogsPath = `/dialogs.html?run=${run}`
    const dialogsUrl = browserServers.sites.static.url(dialogsPath)
    await browserTabs.navigate(page.tabId, dialogsUrl)
    await page.waitForLoaded(dialogsUrl)
    await page.waitForInputReady()
    await page.clickSelector('#beforeunload')
    await page.waitFor(`document.getElementById('beforeunload').checked === true`, 'beforeunload armed')
    // The identity goes out before the reload (025-FR-012), so the page held by the prompt already reports it:
    // only a new document – one without this mark – is the reload.
    await page.eval('window.__beforeLeave = true')
    const skip = await stripLength(window)
    let since = Date.now()
    await browserTabs.choosePreset(page.tabId, 'tablet')
    const row = await leaveRow(window, page.tabId, skip)
    await browserTabs.choosePreset(page.tabId, 'full')
    expect(await deviceState(app, page.tabId), 'the applied preset clears the pending one').toMatchObject({ applied: 'full', pending: null })
    await browserTabs.choosePreset(page.tabId, 'tablet')
    expect(await deviceState(app, page.tabId), 'the later choices joined the reload').toMatchObject({ applied: 'full', pending: 'tablet', chosen: 'tablet' })
    expect(await stripLength(window), 'one leave prompt for the three choices').toBe(skip + 1)
    await advance(app, 500)
    await bridge(window, 'answerStrip', { tabId: page.tabId, requestId: row['requestId'], answer: 'leave' })
    const tabletUa = await presetUserAgent(app, 'tablet')
    await page.waitFor(
      `window.__beforeLeave !== true && navigator.userAgent === ${JSON.stringify(tabletUa)} && document.readyState === 'complete'`,
      'reloaded at Tablet'
    )
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'tablet', pending: null })
    const reloads = requestsTo(dialogsPath, since)
    expect(reloads, 'one reload for rapid changes').toHaveLength(1)
    expect(reloads[0]!.headers['user-agent'], 'the last choice').toBe(tabletUa)

    // One change: one reload, with the new identity.
    const probePath = `/device/probe.html?run=${run}`
    const url = browserServers.sites.static.url(probePath)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    since = Date.now()
    await applyPreset(browserTabs, page, 'phone')
    const documents = requestsTo(probePath, since)
    expect(documents, 'one reload for one change').toHaveLength(1)
    expect(documents[0]!.headers['user-agent']).toBe(await presetUserAgent(app, 'phone'))

    // The applied preset again: nothing reloads.
    since = Date.now()
    await browserTabs.choosePreset(page.tabId, 'phone')
    expect((await deviceState(app, page.tabId)).pending).toBeNull()
    await page.waitFor(`document.readyState === 'complete'`)
    expect(requestsTo(probePath, since)).toHaveLength(0)
  })

  test('Tablet reloads once with the iPad user agent and the iPad page; Full width → Phone landscape → Phone → Tablet landscape → Phone reloads once per identity change and not for the rotation', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const run = `id-seq-${Date.now()}`
    const path = `/__ua-switch?run=${run}`
    const url = browserServers.sites.static.url(path)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const variant = (): Promise<string> => page.eval<string>("document.getElementById('variant').dataset.variant")
    expect(await variant()).toBe('desktop')
    const served = { phone: 'phone', phoneLandscape: 'phone', tablet: 'tablet', tabletLandscape: 'tablet', full: 'desktop' } as const
    // Document requests per step: one per identity change, none for the rotation (Phone landscape → Phone).
    for (const [preset, reloads] of [
      ['tablet', 1],
      ['full', 1],
      ['phoneLandscape', 1],
      ['phone', 0],
      ['tabletLandscape', 1],
      ['phone', 1]
    ] as const) {
      const since = Date.now()
      await applyPreset(browserTabs, page, preset)
      if (reloads === 0) {
        // The settle protocol: the verify of this generation, then a second round trip, before counting.
        await settleInPlace(app, page.tabId, preset)
        await secondRoundTrip(app, page)
      }
      const documents = requestsSince(browserServers.requests, since).filter((r) => r.path === path)
      expect(documents, `${preset}: ${reloads} reload(s)`).toHaveLength(reloads)
      if (reloads === 1) expect(documents[0]!.headers['user-agent'], `${preset}: the document's user agent`).toBe(await presetUserAgent(app, preset))
      expect(await page.eval<string>('navigator.userAgent'), `${preset}: the page's user agent`).toBe(await presetUserAgent(app, preset))
      await expect.poll(variant, { timeout: WAIT_MS, message: `${preset}: the server's ${served[preset]} page` }).toBe(served[preset])
    }
  })

  test('the leave-page prompt applies: Stay keeps the page and the preset, Leave reloads at the new one', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const window = browserTabs.window
    await recordStrip(window)
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/dialogs.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await page.waitForInputReady()
    await page.clickSelector('#beforeunload')
    await page.waitFor(`document.getElementById('beforeunload').checked === true`, 'beforeunload armed')

    let skip = await stripLength(window)
    await browserTabs.choosePreset(page.tabId, 'phone')
    const row = await leaveRow(window, page.tabId, skip)
    expect(row['answers']).toEqual(['leave', 'stay'])
    await advance(app, 500)
    await bridge(window, 'answerStrip', { tabId: page.tabId, requestId: row['requestId'], answer: 'stay' })
    await expect.poll(async () => (await deviceState(app, page.tabId)).chosen, { timeout: WAIT_MS }).toBe('full')
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'full', pending: null })
    expect(await page.eval<boolean>(`document.getElementById('beforeunload').checked`), 'the page stayed').toBe(true)

    // The identity goes out before the reload (025-FR-012), so the page that stays open under the prompt already
    // reports it: only a new document – one without this mark – is the reload.
    await page.eval('window.__beforeLeave = true')
    skip = await stripLength(window)
    await browserTabs.choosePreset(page.tabId, 'phone')
    const again = await leaveRow(window, page.tabId, skip)
    await advance(app, 500)
    await bridge(window, 'answerStrip', { tabId: page.tabId, requestId: again['requestId'], answer: 'leave' })
    const phoneUa = await presetUserAgent(app, 'phone')
    await page.waitFor(
      `window.__beforeLeave !== true && navigator.userAgent === ${JSON.stringify(phoneUa)} && document.readyState === 'complete'`,
      'reloaded at Phone'
    )
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', pending: null, mechanism: 'device' })
  })

  test("an empty tab's first page carries the identity on the document, its stylesheet and its image", async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    await browserTabs.choosePreset(page.tabId, 'phone')
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'phone', mechanism: 'device' })
    const run = `id-empty-${Date.now()}`
    const url = browserServers.sites.static.url(`/device/probe.html?run=${run}`)
    const since = Date.now()
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const phoneUa = await presetUserAgent(app, 'phone')
    const requests = requestsSince(browserServers.requests, since)
    for (const kind of ['document', 'stylesheet', 'image', 'script'] as const) {
      const request = requests.find((r) => DEVICE_PROBE_REQUEST_KINDS[kind]!(r.path))
      expect(request, `a ${kind} request`).toBeTruthy()
      expect(request!.headers['user-agent'], `${kind}: User-Agent`).toBe(phoneUa)
    }
    const probe = await page.readProbe()
    expect(probe.first.userAgent).toBe(phoneUa)
    expect(probe.first.innerWidth).toBe(readGolden().devices.phone.probe.first.innerWidth)
    // Unseen by the history: the blank document is not an entry.
    expect(await browserTabs.waitForState(page.tabId, { committedUrl: url })).toMatchObject({ canGoBack: false })
  })

  test('Full width restores the desktop identity and the full-width layout', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url(`/device/probe.html?run=id-full-${Date.now()}`)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const before = await page.readProbe()
    await applyPreset(browserTabs, page, 'tablet')
    await applyPreset(browserTabs, page, 'full')
    const after = await page.readProbe()
    expect(after.first).toEqual(before.first)
    expect(await deviceState(app, page.tabId)).toMatchObject({ applied: 'full', mechanism: 'none', deviceNote: null })
  })

  test('Back loads fresh with the current preset (no back/forward cache, probe P10)', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const run = `id-bf-${Date.now()}`
    const a = browserServers.sites.static.url(`/device/bfcache-a.html?run=${run}`)
    await browserTabs.navigate(page.tabId, a)
    await page.waitForLoaded(a)
    await applyPreset(browserTabs, page, 'phone')
    const b = browserServers.sites.static.url(`/device/bfcache-b.html?run=${run}`)
    await browserTabs.navigate(page.tabId, b)
    await page.waitForLoaded(b)
    await applyPreset(browserTabs, page, 'tablet')
    await browserTabs.history(page.tabId, 'back')
    const tabletUa = await presetUserAgent(app, 'tablet')
    await page.waitFor(`location.pathname === '/device/bfcache-a.html' && document.readyState === 'complete' && window.__shows.length > 0`, 'back on A')
    const shows = await page.eval<Array<{ persisted: boolean; userAgent: string; innerWidth: number }>>('window.__shows')
    expect(shows).toEqual([{ persisted: false, userAgent: tabletUa, innerWidth: readGolden().devices.tablet.probe.load.innerWidth, maxTouchPoints: 1 }])
  })

  test('a preset change resets the per-site zoom', async ({ browserTabs, browserServers }) => {
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/device/probe.html?run=id-zoom')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await bridge(browserTabs.window, 'zoom', page.tabId, 'in')
    await browserTabs.waitForState(page.tabId, { zoomPercent: 110 })
    await applyPreset(browserTabs, page, 'phone')
    await browserTabs.waitForState(page.tabId, { zoomPercent: 100 })
  })

  test('two tabs keep their own presets', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const phone = await browserTabs.open()
    const full = await browserTabs.open()
    const url = browserServers.sites.static.url(`/device/probe.html?run=id-two-${Date.now()}`)
    for (const page of [phone, full]) {
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
    }
    await applyPreset(browserTabs, phone, 'phone')
    await browserTabs.history(full.tabId, 'reload')
    await full.waitFor(`document.readyState === 'complete'`)
    expect((await phone.readProbe()).first.userAgent).toBe(await presetUserAgent(app, 'phone'))
    expect((await full.readProbe()).first.userAgent).toBe(await presetUserAgent(app, 'full'))
  })

  test('workers (probe P8, a limit): a dedicated worker is the tab\'s; a shared worker and a service worker\'s own navigator show the desktop identity', async ({
    browserTabs,
    browserServers
  }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)
    await browserTabs.choosePreset(page.tabId, 'phone')
    const url = browserServers.sites.static.url(`/device/workers.html?run=id-workers-${Date.now()}`, { secure: true })
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await page.waitFor('window.__workers.dedicated && window.__workers.shared && window.__workers.service', 'three workers reported')
    const workers = await page.eval<Record<'dedicated' | 'shared' | 'service', { userAgent: string; headers: Record<string, string> }>>('window.__workers')
    const phoneUa = await presetUserAgent(app, 'phone')
    const desktopUa = await presetUserAgent(app, 'full')
    // No tab session attaches to a shared worker, and a service worker's own navigator is not overridden:
    // both report the process's default user agent (`app.userAgentFallback`), at every preset – which
    // Erfana sets to the desktop identity, so neither names Electron or Erfana (025-FR-024).
    const defaultUa = await app.evaluate(({ app: electronApp }) => electronApp.userAgentFallback)
    expect(defaultUa, 'the default user agent is the desktop identity').toBe(desktopUa)
    expect(workers.dedicated.userAgent, 'dedicated worker: the tab\'s identity').toBe(phoneUa)
    expect(workers.dedicated.headers['user-agent']).toBe(phoneUa)
    for (const [name, ua] of [
      ['shared worker navigator', workers.shared.userAgent],
      ['shared worker request', workers.shared.headers['user-agent'] ?? ''],
      ['service worker navigator', workers.service.userAgent]
    ] as const) {
      expect(ua, `${name}: no Electron/`).not.toContain('Electron/')
      expect(ua, `${name}: no ERFANA/`).not.toContain('ERFANA/')
    }
    expect(workers.shared.userAgent, 'shared worker: the desktop identity, never the tab\'s').toBe(desktopUa)
    expect(workers.shared.headers['user-agent']).toBe(desktopUa)
    expect(workers.service.userAgent, "service worker's navigator: the desktop identity").toBe(desktopUa)
    // The shared worker's client-hint brands, recorded for the review (no session sets its metadata).
    const sharedBrands = workers.shared.headers['sec-ch-ua'] ?? '(none sent)'
    test.info().annotations.push({ type: 'shared-worker sec-ch-ua', description: sharedBrands })
    expect(sharedBrands, 'shared worker brands: never Electron').not.toMatch(/Electron/i)
    // Its requests follow the last tab that sent an identity – this one.
    expect(workers.service.headers['user-agent'], 'service worker requests: the last writer').toBe(phoneUa)
  })
})
