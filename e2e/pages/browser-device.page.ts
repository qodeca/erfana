// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Device mode in a built-in browser tab (#499): the parity golden, choosing a
 * preset and waiting until it applied, the device hook's state, and the
 * comparisons the device specs share. Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as path from 'node:path'
import { expect, type ElectronApplication } from '@playwright/test'
import type { DeviceModeSnapshot } from '../../src/main/services/browser/page/pageDeviceModeTypes'
import { chromiumBrands } from '../../src/main/services/browser/site/browserUserAgent'
import type { BrowserTabPage } from './browser-tab.page'
import { testHook, type BrowserPagePage, type DeviceProbeReading } from './browser-page.page'

export type DevicePreset = 'phone' | 'phoneLandscape' | 'tablet' | 'tabletLandscape'
export type Preset = DevicePreset | 'full'

/** The identity each preset presents: a landscape preset presents its portrait device's (025-NFR-001). */
const IDENTITY_OF: Readonly<Record<Preset, 'desktop' | 'phone' | 'tablet'>> = {
  full: 'desktop',
  phone: 'phone',
  phoneLandscape: 'phone',
  tablet: 'tablet',
  tabletLandscape: 'tablet'
}

const WAIT_MS = 15_000

/** One device's part of `fixtures/browser/device-parity.golden.json`. */
export interface GoldenDevice {
  deviceName: string
  probe: { first: DeviceProbeReading; load: DeviceProbeReading }
  frame: { first: DeviceProbeReading; load: DeviceProbeReading }
  worker: { userAgent: string; userAgentData: DeviceProbeReading['userAgentData'] }
  noViewport: { clientWidth: number; innerWidth: number; visualViewportScale: number }
  safeArea: DeviceProbeReading['safeArea']
  headers: Record<string, Record<string, string>>
}

export interface Golden {
  provenance: { electron: string; chromium: string; displayScale: number }
  devices: Record<DevicePreset, GoldenDevice>
}

/** The parity golden recorded from Chrome DevTools' own device mode (`npm run record:device-parity`). */
export function readGolden(): Golden {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'browser', 'device-parity.golden.json'), 'utf8')) as Golden
}

/** `PageDeviceMode.snapshot()` through the device hook. */
export type DeviceState = DeviceModeSnapshot

export function deviceState(app: ElectronApplication, tabId: string): Promise<DeviceState> {
  return testHook<DeviceState>(app, 'device', 'deviceState', tabId)
}

/** The user agent the tab presents at `preset`. */
export async function presetUserAgent(app: ElectronApplication, preset: Preset): Promise<string> {
  const identity = await testHook<{ userAgent: string }>(app, 'device', 'identity', IDENTITY_OF[preset])
  return identity.userAgent
}

/**
 * Choose `preset` and wait until it applied and the page in the tab, loaded
 * again (or applied in place), reports its user agent and finished loading.
 * Under device mode, unless DevTools or pick mode owns touch, the page then
 * has one touch point and touch events: `ontouchstart` is fixed when a
 * document is created, so a touch emulation that landed after the new
 * document shows as one touch point without touch events (#499 plan § 1.8).
 * Full width is not checked here: a host's own touch screen shows through.
 */
export async function applyPreset(tabs: BrowserTabPage, page: BrowserPagePage, preset: Preset): Promise<void> {
  const ua = await presetUserAgent(tabs.app, preset)
  await tabs.choosePreset(page.tabId, preset)
  await expect
    .poll(async () => {
      const state = await deviceState(tabs.app, page.tabId)
      return state.applied === preset && state.pending === null
    }, { timeout: WAIT_MS, message: `${preset} applied` })
    .toBe(true)
  await page.waitFor(`navigator.userAgent === ${JSON.stringify(ua)} && document.readyState === 'complete'`, `the page at ${preset}`)
  const state = await deviceState(tabs.app, page.tabId)
  if (state.mechanism !== 'device' || state.devToolsOpen || state.touchSuspended) return
  const shown = await page.eval<{ maxTouchPoints: number; ontouchstart: boolean }>("({ maxTouchPoints: navigator.maxTouchPoints, ontouchstart: 'ontouchstart' in window })")
  // Touch is off on the `<webview>` page host until fix 5 is measured (engine plan A5, A10 Q3): no touch there.
  const touch = state.touchEmulation !== false
  expect(shown, `the page at ${preset}: touch points and touch events`).toEqual(touch ? { maxTouchPoints: 1, ontouchstart: true } : { maxTouchPoints: 0, ontouchstart: false })
}

/**
 * The settle point of a change applied in place (#499 addition, plan-landscape § 8.2 "Settle protocol"): the
 * tab has `preset` applied with nothing pending, and the verify of the current generation answered and
 * matched. Returns that state.
 */
export async function settleInPlace(app: ElectronApplication, tabId: string, preset: Preset): Promise<DeviceState> {
  await expect
    .poll(async () => {
      const s = await deviceState(app, tabId)
      return s.applied === preset && s.pending === null && s.lastVerify !== null && s.lastVerify.generation === s.generation && s.lastVerify.match
    }, { timeout: WAIT_MS, message: `${preset} applied in place and verified` })
    .toBe(true)
  return deviceState(app, tabId)
}

/**
 * One more round trip after the settle point: two task turns and a probe read in the page, then one more
 * snapshot read – so an event or a request still in flight has landed before the second look. Task turns
 * (a `MessageChannel` ping), not animation frames: frames do not run while the test window is occluded.
 */
export async function secondRoundTrip(app: ElectronApplication, page: BrowserPagePage): Promise<DeviceState> {
  await page.eval(`new Promise((resolve) => {
    const turn = (next) => { const channel = new MessageChannel(); channel.port1.onmessage = next; channel.port2.postMessage(0) }
    turn(() => turn(() => resolve(JSON.stringify(window.__deviceProbe ? window.__deviceProbe.collect() : null))))
  })`)
  return deviceState(app, page.tabId)
}

/** `presentedIdentity('desktop')`, read from the app through the device hook (025-FR-024). */
export interface DesktopIdentity {
  userAgent: string
  userAgentMetadata: { brands: Array<{ brand: string; version: string }>; platform: string; mobile: boolean }
}

export function desktopIdentity(app: ElectronApplication): Promise<DesktopIdentity> {
  return testHook<DesktopIdentity>(app, 'device', 'identity', 'desktop')
}

/** `reading` shows Erfana's desktop identity: its user agent and, on a secure page, its client-hint data. */
export function expectDesktopReading(where: string, reading: Pick<DeviceProbeReading, 'userAgent' | 'userAgentData'>, desktop: DesktopIdentity): void {
  expect(reading.userAgent, `${where}: navigator.userAgent`).toBe(desktop.userAgent)
  expect(reading.userAgentData, `${where}: navigator.userAgentData`).toEqual({
    brands: desktop.userAgentMetadata.brands,
    mobile: false,
    platform: desktop.userAgentMetadata.platform
  })
}

/** The touch values a device probe reports (`device/probe.js`), read on any page now. */
export type TouchValues = Pick<DeviceProbeReading, 'maxTouchPoints' | 'ontouchstart' | 'media'>

export function touchValues(page: BrowserPagePage): Promise<TouchValues> {
  return page.eval<TouchValues>(`(() => {
    const choice = (feature, values) => values.find((v) => matchMedia('(' + feature + ': ' + v + ')').matches) ?? null
    return {
      maxTouchPoints: navigator.maxTouchPoints,
      ontouchstart: 'ontouchstart' in window,
      media: {
        pointer: choice('pointer', ['coarse', 'fine', 'none']),
        anyPointer: choice('any-pointer', ['coarse', 'fine', 'none']),
        hover: choice('hover', ['hover', 'none']),
        anyHover: choice('any-hover', ['hover', 'none']),
        orientation: choice('orientation', ['portrait', 'landscape'])
      }
    }
  })()`)
}

/** What a page reports without touch emulation, on a computer with a mouse and no touch screen. */
const NO_TOUCH = { maxTouchPoints: 0, ontouchstart: false, pointer: { pointer: 'fine', anyPointer: 'fine', hover: 'hover', anyHover: 'hover' } } as const

/** Whether the tab emulates touch at Phone and Tablet: not on the `<webview>` page host until fix 5 is measured (engine plan A5). */
export async function emulatesTouch(app: ElectronApplication, tabId: string): Promise<boolean> {
  return (await deviceState(app, tabId)).touchEmulation
}

/** `golden` as a tab with (`touch`) or without touch emulation reports it: every other value stays the golden's. */
export function goldenWithTouch<T extends TouchValues>(golden: T, touch: boolean): T {
  if (touch) return golden
  const { pointer, ...points } = NO_TOUCH
  return { ...golden, ...points, media: { ...golden.media, ...pointer } }
}

/** The page's touch values equal the golden's for `preset` (pick mode off), or no touch where the tab emulates none. */
export async function expectGoldenTouch(app: ElectronApplication, page: BrowserPagePage, preset: DevicePreset, where: string): Promise<void> {
  const golden = readGolden().devices[preset].probe.load
  const recorded: TouchValues = { maxTouchPoints: golden.maxTouchPoints, ontouchstart: golden.ontouchstart, media: golden.media }
  const want = goldenWithTouch(recorded, await emulatesTouch(app, page.tabId))
  await expect.poll(() => touchValues(page), { timeout: WAIT_MS, message: `${where}: the golden's touch values` }).toEqual(want)
}

let chromeMajorRead: number | null = null

/**
 * The major version of the Chromium the app runs on: the `electron` package's binary, the one `electron.launch`
 * starts, asked in Node mode. Read once per worker.
 */
export function runningChromeMajor(): number {
  if (chromeMajorRead === null) {
    const binary = createRequire(__filename)('electron') as string
    const version = execFileSync(binary, ['-p', 'process.versions.chrome'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' })
    chromeMajorRead = Number(/^\d+/.exec(version.trim())?.[0] ?? NaN)
    if (!Number.isInteger(chromeMajorRead)) throw new Error(`Could not read the Chromium version of ${binary}: ${version}`)
  }
  return chromeMajorRead
}

/**
 * The golden's client-hint brands are those of the Chromium it was recorded on: the GREASE brand and its version
 * change with every major. Check they are Chromium's own list for that major, then expect the running Chromium's
 * list instead – so the golden stays valid across Electron upgrades (Electron 46: Chromium 152 → 160).
 */
function withRunningBrands(where: string, golden: Omit<DeviceProbeReading, 'platform'>): Omit<DeviceProbeReading, 'platform'> {
  if (golden.userAgentData === null) return golden
  const recorded = Number(golden.userAgentData.brands.find((b) => b.brand === 'Chromium')?.version)
  expect(golden.userAgentData.brands, `${where}: the golden's brands are Chromium ${recorded}'s own`).toEqual(chromiumBrands(recorded, String(recorded), false))
  const major = runningChromeMajor()
  return { ...golden, userAgentData: { ...golden.userAgentData, brands: chromiumBrands(major, String(major), false) } }
}

/** A brand list as the `sec-ch-ua` header writes it: `"Brand";v="N"` joined by `, `. */
function secChUa(brands: readonly { brand: string; version: string }[]): string {
  return brands.map((b) => `"${b.brand}";v="${b.version}"`).join(', ')
}

/**
 * The golden's request headers with `sec-ch-ua` swapped for the running Chromium's brands, after checking that the
 * recorded header is the recording Chromium's own (as {@link withRunningBrands} does for `navigator.userAgentData`).
 */
export function headersWithRunningBrands(where: string, headers: Record<string, string>): Record<string, string> {
  const recordedHeader = headers['sec-ch-ua']
  if (recordedHeader === undefined) return headers
  const recorded = Number(/"Chromium";v="(\d+)"/.exec(recordedHeader)?.[1])
  expect(recordedHeader, `${where}: the golden's sec-ch-ua is Chromium ${recorded}'s own`).toBe(secChUa(chromiumBrands(recorded, String(recorded), false)))
  const major = runningChromeMajor()
  return { ...headers, 'sec-ch-ua': secChUa(chromiumBrands(major, String(major), false)) }
}

/**
 * `reading` equals the golden one, `navigator.platform` (recorded as `$host`) aside, which must be `hostPlatform`,
 * and the client-hint brands, which are the running Chromium's ({@link withRunningBrands}).
 */
export function expectGoldenReading(where: string, reading: DeviceProbeReading, golden: DeviceProbeReading, hostPlatform: string): void {
  const { platform, ...rest } = reading
  const { platform: goldenPlatform, ...goldenRest } = golden
  expect(goldenPlatform, `${where}: the golden records the host platform`).toBe('$host')
  expect(platform, `${where}: navigator.platform stays the host's`).toBe(hostPlatform)
  expect(rest, where).toEqual(withRunningBrands(where, goldenRest))
}
