// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 addition – rotation in place (plan-landscape § 2.2, § 8.2 R1–R6): Phone ↔ Phone landscape and Tablet ↔
 * Tablet landscape turn the device without a reload, as Chrome's rotate does. The live page keeps its token,
 * its typed text and its zoom, gets exactly one `orientationchange` and one `screen.orientation` change, and
 * reads – after the settle point – exactly what a fresh load at the new preset reads (the parity golden).
 * A change across devices still reloads once and resets the zoom.
 *
 * Every in-place check follows the settle protocol: wait for the verify of the current generation, read the
 * page's log and the server's requests, make a second round trip and read both again. Condition-based waits
 * only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { requestsSince, testHook, type BrowserPagePage, type DeviceProbeReading } from './pages/browser-page.page'
import type { BrowserTabPage } from './pages/browser-tab.page'
import {
  applyPreset,
  deviceState,
  expectGoldenReading,
  readGolden,
  secondRoundTrip,
  settleInPlace,
  type DevicePreset
} from './pages/browser-device.page'
import { cssToDip, doubleTapDip, rectOf, tapDip } from './pages/browser-device-input.page'

const WAIT_MS = 15_000

interface OrientationEntry {
  type: 'orientationchange' | 'screenOrientationChange' | 'resize' | 'landscapeQuery'
  windowOrientation: number | null
  screenOrientation: string | null
  innerWidth: number
  innerHeight: number
  landscape: boolean
}

/**
 * A tap on the centre of `selector`: its CSS px mapped through the fit, the zoom and the pinch to view DIP. It waits
 * until the page answered the placed scale first: a preset applies its values before the view is placed, and the
 * fit's scale follows in a trailing send, so a tap mapped with the old scale lands its delayed click (the
 * double-tap wait of a page with no viewport tag) at the new one, off its target.
 */
async function tapSelector(app: BrowserTabPage['app'], page: BrowserPagePage, selector: string): Promise<void> {
  await expect
    .poll(async () => {
      const state = await deviceState(app, page.tabId)
      return state.answeredScale !== null && state.answeredScale === state.scale
    }, { timeout: WAIT_MS, message: 'the placed scale is the one the page answered' })
    .toBe(true)
  const box = await rectOf(page, selector)
  await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
}

function zoomIn(browserTabs: BrowserTabPage, tabId: string): Promise<unknown> {
  return browserTabs.window.evaluate(
    (id) => (window as unknown as { api: { browserTab: { zoom(id: string, step: string): unknown } } }).api.browserTab.zoom(id, 'in'),
    tabId
  )
}

/** Zoom the page in to 125% (100 → 110 → 125). */
async function zoomTo125(browserTabs: BrowserTabPage, tabId: string): Promise<void> {
  await zoomIn(browserTabs, tabId)
  await browserTabs.waitForState(tabId, { zoomPercent: 110 })
  await zoomIn(browserTabs, tabId)
  await browserTabs.waitForState(tabId, { zoomPercent: 125 })
}

const log = (page: BrowserPagePage): Promise<OrientationEntry[]> => page.eval<OrientationEntry[]>('window.__orientationLog')
const count = (entries: readonly OrientationEntry[], type: OrientationEntry['type']): number => entries.filter((e) => e.type === type).length

/** Record strip events in Erfana's window (the leave-page row), as the identity spec does. */
async function recordStrip(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as { __rotStrip?: unknown[]; api: { browserTab: Record<string, (...args: unknown[]) => unknown> } }
    if (w.__rotStrip) return
    const rows: unknown[] = []
    w.__rotStrip = rows
    w.api.browserTab['onStrip']!((e: unknown) => rows.push(e))
  })
}

/** The newest leave-page row added for `tabId`, or `null`. */
function lastLeaveRow(window: Page, tabId: string): Promise<{ requestId?: unknown } | null> {
  return window.evaluate(
    (id) =>
      ((window as unknown as { __rotStrip?: Array<{ tabId?: string; op?: string; row?: { kind?: string; requestId?: unknown } }> }).__rotStrip ?? [])
        .filter((e) => e.tabId === id && e.op === 'add' && e.row?.kind === 'leavePage')
        .at(-1)?.row ?? null,
    tabId
  )
}

const advance = (app: ElectronApplication, ms: number): Promise<void> => testHook(app, 'clock', 'advance', ms)

function leaveRows(window: Page, tabId: string): Promise<number> {
  return window.evaluate(
    (id) =>
      ((window as unknown as { __rotStrip?: Array<{ tabId?: string; op?: string; row?: { kind?: string } }> }).__rotStrip ?? []).filter(
        (e) => e.tabId === id && e.op === 'add' && e.row?.kind === 'leavePage'
      ).length,
    tabId
  )
}

test.describe('#499 rotation in place', () => {
  for (const [portrait, landscape] of [
    ['phone', 'phoneLandscape'],
    ['tablet', 'tabletLandscape']
  ] as const satisfies ReadonlyArray<readonly [DevicePreset, DevicePreset]>) {
    test(`${portrait} → ${landscape} → ${portrait} rotates in place: no reload, one orientation event each way, the fresh-load values, the zoom kept`, async ({
      browserTabs,
      browserServers
    }) => {
      const app = browserTabs.app
      const golden = readGolden().devices
      const page = await browserTabs.open()
      expect(await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)
      const run = `rot-${portrait}-${Date.now()}`
      const path = `/device/orientation.html?run=${run}`
      const url = browserServers.sites.static.url(path, { secure: true })
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
      const hostPlatform = await page.eval<string>('navigator.platform')
      await applyPreset(browserTabs, page, portrait)
      await page.waitFor(`window.__probe && window.__probe.done && document.readyState === 'complete'`, 'the orientation page at the portrait preset')
      const token = await page.eval<string>('window.__pageToken')
      // Under touch emulation a mouse move is no hover, so the field is tapped, not clicked.
      await expect
        .poll(async () => {
          await tapSelector(app, page, '#field')
          return page.eval<boolean>("document.activeElement === document.getElementById('field')")
        }, { timeout: WAIT_MS, message: 'the field focused by a tap' })
        .toBe(true)
      await page.type('rotated text')
      await page.waitFor(`document.getElementById('field').value === 'rotated text'`, 'the typed text')
      // A 125% zoom, so "the zoom stays" can fail (finding 2).
      await zoomTo125(browserTabs, page.tabId)

      for (const [to, angle] of [
        [landscape, 90],
        [portrait, 0]
      ] as const) {
        await page.eval('window.__orientationLog.length = 0')
        const before = await deviceState(app, page.tabId)
        const since = Date.now()
        await browserTabs.choosePreset(page.tabId, to)
        const settled = await settleInPlace(app, page.tabId, to)
        // The orientation events land with the page's next frames, after the verify: wait for them, then read.
        await page.waitFor(
          `(() => {
            const entries = window.__orientationLog
            const resize = entries.filter((e) => e.type === 'resize').at(-1)
            return entries.some((e) => e.type === 'orientationchange') && entries.some((e) => e.type === 'screenOrientationChange') &&
              entries.some((e) => e.type === 'landscapeQuery' && e.landscape === ${angle === 90}) &&
              resize !== undefined && resize.innerWidth === innerWidth && resize.innerHeight === innerHeight
          })()`,
          `${to}: the orientation events landed`
        )
        const reads = async (): Promise<{ documents: number; entries: OrientationEntry[] }> => ({
          documents: requestsSince(browserServers.requests, since).filter((r) => r.path === path).length,
          entries: await log(page)
        })
        const first = await reads()
        const again = await secondRoundTrip(app, page)
        const second = await reads()
        expect(second, `${to}: nothing more after a second round trip`).toEqual(first)
        expect(again.generation, `${to}: no later apply`).toBe(settled.generation)

        expect(first.documents, `${to}: no document request`).toBe(0)
        expect(count(first.entries, 'orientationchange'), `${to}: one orientationchange`).toBe(1)
        expect(count(first.entries, 'screenOrientationChange'), `${to}: one screen.orientation change`).toBe(1)
        expect(count(first.entries, 'resize'), `${to}: at least one resize`).toBeGreaterThanOrEqual(1)
        expect(await page.eval<number | null>("typeof window.orientation === 'number' ? window.orientation : null"), `${to}: window.orientation`).toBe(angle)
        expect(await page.eval<string>('window.__pageToken'), `${to}: the same document`).toBe(token)
        expect(await page.eval<string>("document.getElementById('field').value"), `${to}: the typed text`).toBe('rotated text')
        expect(settled.rotationsInPlace, `${to}: one rotation sent in place`).toBe(before.rotationsInPlace + 1)
        expect(settled.mechanism).toBe('device')
        await browserTabs.waitForState(page.tabId, { zoomPercent: 125, widthPreset: to })

        // In place equals a fresh load at the new preset: the parity golden, key by key.
        const reading = await page.eval<DeviceProbeReading>('window.__deviceProbe.collect()')
        expectGoldenReading(`${to} in place`, reading, golden[to].probe.load, hostPlatform)
      }
    })
  }

  test('a rotation shows no leave prompt and keeps the page', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    await recordStrip(browserTabs.window)
    const page = await browserTabs.open()
    const path = '/dialogs.html'
    const url = browserServers.sites.static.url(path)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    await tapSelector(app, page, '#beforeunload')
    await page.waitFor(`document.getElementById('beforeunload').checked === true`, 'beforeunload armed')

    const since = Date.now()
    await browserTabs.choosePreset(page.tabId, 'phoneLandscape')
    await settleInPlace(app, page.tabId, 'phoneLandscape')
    await secondRoundTrip(app, page)
    expect(await leaveRows(browserTabs.window, page.tabId), 'no leave-page prompt').toBe(0)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path === path), 'no reload').toEqual([])
    expect(await page.eval<boolean>(`document.getElementById('beforeunload').checked`), 'the page stayed').toBe(true)
    expect(await page.eval<number>('screen.width')).toBe(844)

    // Positive control (L-3): the same page and recorder do show the prompt for a change across devices.
    await browserTabs.choosePreset(page.tabId, 'tablet')
    await expect.poll(() => leaveRows(browserTabs.window, page.tabId), { timeout: WAIT_MS, message: 'the leave-page prompt across devices' }).toBe(1)
    const row = await lastLeaveRow(browserTabs.window, page.tabId)
    await advance(app, 500)
    await browserTabs.window.evaluate(
      (answer) => (window as unknown as { api: { browserTab: { answerStrip(a: unknown): unknown } } }).api.browserTab.answerStrip(answer),
      { tabId: page.tabId, requestId: row?.requestId, answer: 'stay' }
    )
    await expect.poll(async () => (await deviceState(app, page.tabId)).chosen, { timeout: WAIT_MS, message: 'Stay keeps Phone landscape' }).toBe('phoneLandscape')
  })

  test('a double-tap-zoomed page rotates to the fresh-load page scale, and back', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const golden = readGolden().devices
    const page = await browserTabs.open()
    const path = `/device/no-viewport.html?run=rot-dt-${Date.now()}`
    const url = browserServers.sites.static.url(path)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const scale = (): Promise<number> => page.eval<number>('visualViewport.scale')
    const fresh = golden.phone.noViewport.visualViewportScale
    // The probe writes its readings into the page after load, which widens it past 980 px; empty them, so the
    // page is the one the golden read at load.
    await page.eval("document.querySelectorAll('pre').forEach((pre) => { pre.textContent = '' }); 0")
    await expect.poll(scale, { timeout: WAIT_MS, message: "the golden's page scale" }).toBeCloseTo(fresh, 2)
    // Zoom in with a double tap on the paragraph (the touch helper the pick suites use), repeated until the page
    // takes it, as the geometry suite does; the row fails loudly if it never zoomed.
    const paragraph = await rectOf(page, 'p')
    await expect
      .poll(async () => {
        await doubleTapDip(app, page.tabId, await cssToDip(app, page, { x: paragraph.x + paragraph.width / 2, y: paragraph.y + 10 }))
        return scale()
      }, { timeout: WAIT_MS, message: 'the double tap zoomed the page in' })
      .toBeGreaterThan(fresh + 0.02)

    const since = Date.now()
    for (const to of ['phoneLandscape', 'phone'] as const) {
      await browserTabs.choosePreset(page.tabId, to)
      await settleInPlace(app, page.tabId, to)
      // The page applies its new page scale with its next frames, after the verify; a stray scale never gets there.
      const want = golden[to].noViewport.visualViewportScale
      await expect.poll(scale, { timeout: WAIT_MS, message: `${to}: the fresh-load page scale` }).toBeCloseTo(want, 2)
      await secondRoundTrip(app, page)
      expect(await scale(), `${to}: still the fresh-load page scale`).toBeCloseTo(want, 2)
    }
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path === path), 'no reload').toEqual([])
  })

  test('two rotations in a row end at portrait, in place', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const golden = readGolden().devices.phone
    const page = await browserTabs.open()
    expect(await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)
    const path = `/device/orientation.html?run=rot-twice-${Date.now()}`
    const url = browserServers.sites.static.url(path, { secure: true })
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    const hostPlatform = await page.eval<string>('navigator.platform')
    await applyPreset(browserTabs, page, 'phone')
    const before = await deviceState(app, page.tabId)
    const since = Date.now()
    // Without waiting in between.
    await browserTabs.choosePreset(page.tabId, 'phoneLandscape')
    await browserTabs.choosePreset(page.tabId, 'phone')
    const settled = await settleInPlace(app, page.tabId, 'phone')
    await secondRoundTrip(app, page)
    expect(settled.rotationsInPlace, 'both rotations went out in place').toBe(before.rotationsInPlace + 2)
    expect(requestsSince(browserServers.requests, since).filter((r) => r.path === path), 'no document request').toEqual([])
    expectGoldenReading('phone after two rotations', await page.eval<DeviceProbeReading>('window.__deviceProbe.collect()'), golden.probe.load, hostPlatform)
  })

  test('a change across devices reloads once and resets the zoom', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const page = await browserTabs.open()
    const path = `/device/orientation.html?run=rot-across-${Date.now()}`
    const url = browserServers.sites.static.url(path)
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    await zoomTo125(browserTabs, page.tabId)
    const token = await page.eval<string>('window.__pageToken')
    const since = Date.now()
    await applyPreset(browserTabs, page, 'tabletLandscape')
    const documents = requestsSince(browserServers.requests, since).filter((r) => r.path === path)
    expect(documents, 'one reload').toHaveLength(1)
    await browserTabs.waitForState(page.tabId, { zoomPercent: 100, widthPreset: 'tabletLandscape' })
    await page.waitFor(`window.__pageToken !== ${JSON.stringify(token)}`, 'a new document')
    expect((await deviceState(app, page.tabId)).rotationsInPlace).toBe(0)
  })
})
