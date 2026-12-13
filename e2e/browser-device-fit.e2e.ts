// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 device fit (plan § 6, M3): at Phone and Tablet the device box is
 * scaled to fit the page area – the scale is min(1, width ÷ device width,
 * height ÷ device height), floored to whole pixels – and centred on both
 * axes; resizing the area re-fits with no reload; a device command that
 * times out, or a debugger that detaches, falls back to the preset width
 * only, which the toolbar names ("Width only").
 *
 * Pages are read through the main-process hooks; condition-based waits only.
 */
import type { ElectronApplication, Locator } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi } from './pages/browser-send.page'
import { PAGE_AREA } from './pages/browser-tab.page'
import { requestsSince, testHook } from './pages/browser-page.page'
import { applyPreset, deviceState, readGolden } from './pages/browser-device.page'

const WAIT_MS = 15_000

interface Placement {
  clip: { x: number; y: number; width: number; height: number }
  view: { x: number; y: number; width: number; height: number }
  fit: { kind: 'device'; scale: number } | { kind: 'width'; scale: number } | null
}

function placement(app: ElectronApplication, tabId: string): Promise<Placement> {
  return testHook<Placement>(app, 'page', 'placement', tabId)
}

/** The view a device box of `device` gets in `area`: floored to whole pixels, centred, the sent scale the smaller axis's. */
function expectedFit(area: { x: number; y: number; width: number; height: number }, device: { width: number; height: number }) {
  const s = Math.min(1, area.width / device.width, area.height / device.height)
  const width = Math.floor(device.width * s + 1e-9)
  const height = Math.floor(device.height * s + 1e-9)
  return {
    view: { x: area.x + Math.floor((area.width - width) / 2), y: area.y + Math.floor((area.height - height) / 2), width, height },
    scale: Math.min(width / device.width, height / device.height)
  }
}

/**
 * The pick row's drawn children that cut their content (`scrollWidth > clientWidth`) or reach outside the
 * row's box, by class – empty when nothing clips.
 */
/** The pick row's content-box width: what its container queries (`container-type: inline-size`) measure. */
function rowContentWidth(row: Locator): Promise<number> {
  return row.evaluate((el) => {
    const style = getComputedStyle(el)
    return el.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })
}

/** Size the panel until the pick row's container width is `width` (its padding steps with the panel's tier). */
async function setRowWidth(send: BrowserSendUi, width: number): Promise<void> {
  await expect(async () => {
    const panel = (await send.panel.root.boundingBox())?.width ?? 0
    const off = (await rowContentWidth(send.pick.row)) - width
    if (Math.abs(off) >= 0.5) await send.ui.setPanelWidth(send.panel, Math.round(panel - off))
    expect(await rowContentWidth(send.pick.row)).toBeCloseTo(width, 0)
  }).toPass({ timeout: WAIT_MS })
}

function clippedChildren(row: Locator): Promise<string[]> {
  return row.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const clipped: string[] = []
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const rect = child.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      const cut = child.scrollWidth > child.clientWidth
      const outside = rect.left < box.left - 0.5 || rect.right > box.right + 0.5
      if (cut || outside) clipped.push(`${child.className}: scroll ${child.scrollWidth}, client ${child.clientWidth}, ${rect.left}–${rect.right} in ${box.left}–${box.right}`)
    }
    return clipped
  })
}

test.describe('#499 device fit', () => {
  for (const preset of ['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const) {
    test(`${preset}: the device box is scaled to fit and centred; a resize re-fits with no reload`, async ({ browserTabs, browserServers }) => {
      const app = browserTabs.app
      const golden = readGolden().devices[preset].probe.load
      const device = { width: golden.innerWidth, height: golden.innerHeight }
      const page = await browserTabs.open()
      const run = `fit-${preset}-${Date.now()}`
      const url = browserServers.sites.static.url(`/device/probe.html?run=${run}`)
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
      await applyPreset(browserTabs, page, preset)

      const first = expectedFit(PAGE_AREA, device)
      await expect.poll(async () => (await placement(app, page.tabId)).view, { timeout: WAIT_MS }).toEqual(first.view)
      expect((await placement(app, page.tabId)).fit).toEqual({ kind: 'device', scale: first.scale })
      await expect.poll(async () => (await deviceState(app, page.tabId)).sentScale, { timeout: WAIT_MS, message: 'the fit scale sent' }).toBe(first.scale)
      const state = await browserTabs.lastState(page.tabId)
      // The state names the scale only while scaled (Phone landscape fits this area at 1).
      const fitScale = (state as unknown as { fitScale?: number }).fitScale
      if (first.scale < 1) expect(fitScale).toBeCloseTo(first.scale, 10)
      else expect(fitScale).toBeUndefined()
      // The page still lays out at the device's size: the scale is visual only.
      expect(await page.eval<number>('innerWidth')).toBe(device.width)

      // A smaller area: a new fit, no reload.
      const since = Date.now()
      const smaller = { ...PAGE_AREA, width: 300, height: 400 }
      await browserTabs.moveTo(page.tabId, smaller)
      const second = expectedFit(smaller, device)
      await expect.poll(async () => (await placement(app, page.tabId)).view, { timeout: WAIT_MS }).toEqual(second.view)
      await expect.poll(async () => (await deviceState(app, page.tabId)).sentScale, { timeout: WAIT_MS, message: 'the new scale sent' }).toBe(second.scale)
      expect(await page.eval<number>('innerWidth')).toBe(device.width)
      expect(requestsSince(browserServers.requests, since).filter((r) => r.path.startsWith('/device/probe.html')), 'no reload').toEqual([])
    })
  }

  for (const fault of ['timeout', 'detach'] as const) {
    test(`a device ${fault} falls back to the preset width only, named in the state`, async ({ browserTabs, browserServers }) => {
      const app = browserTabs.app
      const page = await browserTabs.open()
      const url = browserServers.sites.static.url(`/device/probe.html?run=fit-${fault}-${Date.now()}`)
      await browserTabs.navigate(page.tabId, url)
      await page.waitForLoaded(url)
      expect(await testHook<boolean>(app, 'device', 'fault', page.tabId, fault)).toBe(true)
      await browserTabs.choosePreset(page.tabId, 'phone')
      await expect
        .poll(async () => (await deviceState(app, page.tabId)).mechanism, { timeout: WAIT_MS, message: 'width only' })
        .toBe('desktop-fit')
      const state = await deviceState(app, page.tabId)
      expect(state).toMatchObject({ applied: 'phone', deviceNote: 'widthOnly' })
      if (fault === 'detach') expect(state.detachedForLife).toBe(true)
      await browserTabs.waitForState(page.tabId, { deviceNote: 'widthOnly', widthPreset: 'phone' } as never)
      // Width only: the page is laid out at the preset width, with the desktop identity.
      await page.waitFor(`innerWidth === ${readGolden().devices.phone.probe.load.innerWidth} && document.readyState === 'complete'`, 'the preset width')
      // The preset width fits the area unscaled: a plain view of that width, no device fit.
      const placed = await placement(app, page.tabId)
      expect(placed.fit?.kind ?? 'none').not.toBe('device')
      expect(placed.view.width).toBe(readGolden().devices.phone.probe.load.innerWidth)
    })
  }
  /**
   * The clip gate (#499 addition, plan-landscape § 1.3), for the icon-only toolbar (#508): with the longest
   * preset, "Tablet landscape, 1024px", scaled and width only, the width preset is an icon whose name carries
   * all of it, and the words move to the status bar. The agent still runs under a 15-character program name (the
   * kernel's process-name limit on Linux), as before. At 700, 701 and 800 px no pick-row child cuts its content or
   * leaves the row, and the status bar cuts no word.
   */
  test('the pick row never clips at 700, 701 and 800 px with Tablet landscape scaled and width only; the words are in the status bar', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    test.skip(process.platform === 'win32', 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    const agent = 'clip-gate-agent'
    await send.startStubAs(agent, test.info().outputPath('links'), test.info().outputPath('agent.bin'), new RegExp(`· ${agent}, target terminal$`))
    await send.load(browserServers.sites.static.url(`/device/probe.html?run=fit-clip-${Date.now()}`))
    const tabId = await send.panel.tabId()
    expect(await testHook<boolean>(appWithTestProject, 'device', 'fault', tabId, 'detach')).toBe(true)
    await windowWithTestProject.evaluate(
      ([id, preset]) => (window as unknown as { api: { browserTab: { widthPreset(t: string, p: string): Promise<unknown> } } }).api.browserTab.widthPreset(id, preset),
      [tabId, 'tabletLandscape'] as const
    )
    const width = send.pick.row.getByRole('button', { name: /^Page width: Tablet landscape, 1024px, \d+%, width only$/ })
    await expect(width).toBeVisible({ timeout: WAIT_MS })
    // Icon only (#508): the button draws no words; the status bar shows them.
    await expect(width).toHaveText('')
    for (const panelWidth of [700, 701, 800]) {
      await setRowWidth(send, panelWidth)
      await expect(width).toBeVisible()
      await expect(send.pick.statusItem('widthOnly')).toHaveText('Width only')
      await expect(send.pick.statusItem('preset')).toHaveText('Tablet landscape, 1024px')
      await expect.poll(() => clippedChildren(send.pick.row), { timeout: WAIT_MS, message: `no pick-row child clips at ${panelWidth} px` }).toEqual([])
      const bar = await send.pick.status.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      expect(bar.scroll, `the status bar fits at ${panelWidth} px`).toBeLessThanOrEqual(bar.client)
    }
  })
})
