// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * PageDeviceMode (#499 plan § 1.1–§ 1.8): effects become sends in Chrome's
 * order, placement and zoom change only when a preset applies, the scale is
 * throttled and queued while frozen, timeouts count only when the page can
 * answer, stale generations are dropped, the width-only switch runs in order,
 * a detach is for life, DevTools closing clears before it sets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import type { Clock, TimerHandle } from '../../../../shared/clock'
import { DEVICE_PROFILES, type DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { WidthPresetId } from '../../../../shared/browser/widthPresets'
import type { DeviceEmulationPort, DeviceFacts } from '../cdp/cdpDeviceEmulation'
import { DEVICE_COMMAND_TIMEOUT_MS, DEVICE_SCREENSHOT_TIMEOUT_MS, PageDeviceMode, RELOAD_START_TIMEOUT_MS, SCALE_THROTTLE_MS, type PresetReloadOutcome } from './PageDeviceMode'
import type { PageMode, PlacementFit } from './widthPresetLayout'
import { factsMatch } from './pageDeviceCapture'

const PHONE = DEVICE_PROFILES.phone

/** The fake-timer clock: `withTimeout` runs on the global timers, so the device mode's own timers do too. */
const TIMER_CLOCK: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout'> = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms) as unknown as TimerHandle,
  clearTimeout: (handle) => clearTimeout(handle as unknown as NodeJS.Timeout)
}
const PHONE_FACTS: DeviceFacts = {
  screenWidth: 390,
  screenHeight: 844,
  devicePixelRatio: 3,
  userAgent: PHONE.userAgent,
  maxTouchPoints: 1,
  innerWidth: 390,
  innerHeight: 844
}

/** What a page reports while no metrics override is in force: the desktop screen. */
const CLEARED_FACTS: DeviceFacts = { ...PHONE_FACTS, screenWidth: 1920, screenHeight: 1080, devicePixelRatio: 2, innerWidth: 800, innerHeight: 600 }

/**
 * A stateful port: an answered `clearMetrics` makes the facts read report the desktop screen until a
 * `setMetrics` answers, as the page does – so a verify that reads between the two sees a mismatch.
 */
function fakePort() {
  const calls: string[] = []
  const probe = { isRunning: true, isHung: false }
  let hang = false
  /** While on, every operation's answer waits in `held` until `release` lets it through, in send order. */
  let holding = false
  const held: (() => void)[] = []
  let facts: DeviceFacts | null = PHONE_FACTS
  let metricsCleared = false
  let detached: (() => void) | null = null
  let startPayload: ((t: never) => { touch: boolean }) | null = null
  const op = (name: string, answered?: () => void) => (): Promise<void> => {
    calls.push(name)
    if (hang) return new Promise<void>(() => undefined)
    if (holding)
      return new Promise<void>((resolve) =>
        held.push(() => {
          answered?.()
          resolve()
        })
      )
    answered?.()
    return Promise.resolve()
  }
  const port: DeviceEmulationPort = {
    attached: true,
    probe,
    resetPageScale: op('reset'),
    setMetrics: (profile, scale) => op(`metrics ${profile} ${scale.toFixed(3)}`, () => (metricsCleared = false))(),
    clearMetrics: op('clear', () => (metricsCleared = true)),
    setSafeArea: op('safeArea'),
    setIdentity: (id) => op(`identity ${id}`)(),
    setTouch: (on) => op(`touch ${on}`)(),
    readFacts: () => {
      calls.push('facts')
      return hang ? new Promise(() => undefined) : Promise.resolve(metricsCleared ? CLEARED_FACTS : facts)
    },
    captureScreenshot: () => {
      calls.push('screenshot')
      return hang ? new Promise(() => undefined) : Promise.resolve(new Uint8Array([1, 2, 3]))
    },
    setStartPayload: (p) => (startPayload = p as never),
    onDetached: (listener) => {
      detached = listener
      return () => (detached = null)
    },
    detachForTest: () => detached?.()
  }
  return {
    port,
    calls,
    probe,
    hang: (on: boolean) => (hang = on),
    hold: (on: boolean) => (holding = on),
    /** Answer the first `count` held operations (all when omitted). */
    release: (count = held.length) => held.splice(0, count).forEach((answer) => answer()),
    setFacts: (f: DeviceFacts | null) => (facts = f),
    detach: () => detached?.(),
    startTouch: () => startPayload?.({} as never).touch
  }
}

function setup(
  options: { hasDocument?: boolean; erfanaPage?: boolean; onMode?: (mode: PageMode) => void; startsInsideReload?: boolean; platform?: NodeJS.Platform; touchEmulation?: boolean } = {}
) {
  const fake = fakePort()
  const modes: PageMode[] = []
  let fit: PlacementFit | null = null
  /** The device the view is placed at; `viewOut` keeps the view out, as TabViewFrame does while held out or hidden. */
  let placedDevice: DeviceProfileId | null = null
  let viewOut = false
  let hasDocument = options.hasDocument ?? true
  let erfanaPage = options.erfanaPage ?? false
  let errorPage = false
  const outcomes: PresetReloadOutcome[] = []
  const abandoned = vi.fn()
  const contents = { isDestroyed: () => false, enableDeviceEmulation: vi.fn(), disableDeviceEmulation: vi.fn(), getZoomFactor: () => 1 }
  const page = { endPick: vi.fn(), resetZoom: vi.fn(), showsErrorPage: () => errorPage }
  const stateChanged = vi.fn()
  const mode: PageDeviceMode = new PageDeviceMode({
    contents,
    frame: {
      setMode: (m) => {
        modes.push(m)
        options.onMode?.(m)
        // Out of the window the frame places nothing: the fit of the last placement stays (TabViewFrame).
        if (viewOut) {
          placedDevice = null
          return
        }
        placedDevice = m !== 'full' && 'device' in m ? m.device.id : null
        // The frame re-places at once and reports the fit, as TabViewFrame does (a turned box fits smaller).
        const deviceScale = m !== 'full' && 'device' in m && m.device.orientation === 'landscape' ? 0.4 : 0.5
        fit = m === 'full' ? null : 'device' in m ? { kind: 'device', scale: deviceScale } : { kind: 'width', width: m.width, height: 1000, scale: 0.5 }
        mode.placement(fit)
      },
      get currentFit() {
        return fit
      },
      get placedDevice() {
        return placedDevice
      }
    },
    clock: TIMER_CLOCK,
    reloadForPreset: (outcome) => {
      outcomes.push(outcome)
      // Chromium starts a reload of a page without a `beforeunload` handler inside the call (measured, Electron 44).
      if (options.startsInsideReload === true) mode.navigationStarted()
      return abandoned
    },
    hasDocument: () => hasDocument,
    erfanaPage: () => erfanaPage,
    stateChanged,
    // Pinned, so no rule depends on the host running the suite.
    platform: options.platform ?? 'darwin',
    ...(options.touchEmulation === undefined ? {} : { touchEmulation: options.touchEmulation })
  })
  mode.connectCdp(fake.port)
  mode.connectPage(page)
  return {
    mode,
    fake,
    modes,
    outcomes,
    abandoned,
    contents,
    page,
    stateChanged,
    setDocument: (v: boolean) => (hasDocument = v),
    setErfanaPage: (v: boolean) => (erfanaPage = v),
    setErrorPage: (v: boolean) => (errorPage = v),
    setViewOut: (v: boolean) => (viewOut = v)
  }
}

/**
 * Choose `preset` and let the reload's navigation start apply it: the reload goes out once a touch or identity
 * change answered, then the values, the placement and its scale.
 */
async function applyByReload(h: ReturnType<typeof setup>, preset: WidthPresetId): Promise<void> {
  h.mode.choose(preset)
  await vi.advanceTimersByTimeAsync(0)
  h.mode.navigationStarted()
  await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

describe('PageDeviceMode – preset change', () => {
  it('places the view only after the device values answered (placed first, the old document keeps a stray page scale)', async () => {
    const h = setup()
    h.fake.hang(true)
    h.mode.choose('phone')
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toContain('identity phone')
    expect(h.modes).toEqual([])
    // A value that never answers places the view at its timeout, no later.
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.modes).toEqual([{ device: PHONE }])
  })

  it('QG11-1 an older apply answering late does not place the view before the newer preset\'s values answered', async () => {
    const h = setup()
    h.fake.hold(true)
    h.mode.choose('phone')
    h.mode.navigationStarted()
    const phoneSends = h.fake.calls.length
    h.mode.choose('tablet')
    h.mode.navigationStarted()
    expect(h.fake.calls.slice(phoneSends)).toContain('identity tablet')
    // Phone's answers land first: the Tablet values are still out, so nothing is placed.
    h.fake.release(phoneSends)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes).toEqual([])
    h.fake.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes).toEqual([{ device: DEVICE_PROFILES.tablet }])
  })

  it('a choice sends touch and the identity first, reloads once both answered, and sends the rest, places and zooms nothing until the navigation start', async () => {
    const h = setup()
    h.fake.hold(true)
    h.mode.choose('phone')
    expect(h.page.endPick).toHaveBeenCalledTimes(1)
    expect(h.mode.chosen).toBe('phone')
    expect(h.mode.applied).toBe('full')
    // Touch and the identity alone, before the reload, as Chrome's DevTools: a document reads `ontouchstart` once,
    // when it is created, and its parser's first requests carry the identity its renderer had at the commit.
    expect(h.fake.calls).toEqual(['touch true', 'identity phone'])
    // The reload waits for both answers; the start timer counts from when the reload goes out.
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
    expect(h.outcomes).toHaveLength(0)
    expect(h.abandoned).not.toHaveBeenCalled()
    expect(h.mode.applied).toBe('full')
    // Touch answered, the identity not yet: still no reload.
    h.fake.release(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.outcomes).toHaveLength(0)
    h.fake.hold(false)
    h.fake.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.outcomes).toHaveLength(1)
    expect(h.fake.calls).toEqual(['touch true', 'identity phone'])
    expect(h.modes).toEqual([])
    expect(h.page.resetZoom).not.toHaveBeenCalled()
    h.mode.navigationStarted()
    expect(h.page.resetZoom).toHaveBeenCalledTimes(1)
    // Chrome's order, at the scale of the placement still on screen; the view is placed once they answered.
    expect(h.fake.calls.slice(2)).toEqual(['reset', 'metrics phone 1.000', 'identity phone', 'touch true', 'safeArea'])
    expect(h.modes).toEqual([])
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes).toEqual([{ device: PHONE }])
    expect(h.mode.mechanism).toBe('device')
    // The placed scale follows, throttled; the snapshot names the scale in force.
    expect(h.mode.snapshot()).toMatchObject({ scale: 0.5, sentScale: 1 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls.slice(7)).toEqual(['metrics phone 0.500'])
    expect(h.mode.snapshot().sentScale).toBe(0.5)
    expect(h.outcomes).toHaveLength(1)
    expect(h.abandoned).not.toHaveBeenCalled()
  })

  it('a choice that keeps touch but changes the identity (Phone → Tablet) sends the identity alone and reloads once it answered', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.fake.hold(true)
    h.mode.choose('tablet')
    expect(h.fake.calls).toEqual(['identity tablet'])
    expect(h.outcomes).toHaveLength(1)
    h.fake.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.outcomes).toHaveLength(2)
  })

  it('a choice that changes neither touch nor the identity (width only, Phone → Tablet) reloads at once and sends nothing before the navigation start', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.detach()
    expect(h.mode.mechanism).toBe('desktop-fit')
    h.fake.calls.length = 0
    h.mode.choose('tablet')
    expect(h.outcomes).toHaveLength(2)
    expect(h.fake.calls).toEqual([])
  })

  it('an identity that never answers holds the reload only for its time limit', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.fake.hang(true)
    h.mode.choose('tablet')
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS - 1)
    expect(h.outcomes).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.outcomes).toHaveLength(2)
    expect(mockLogger.debug).toHaveBeenCalledWith('Browser tab device identity not sent', { id: 'tablet', error: 'TimeoutError' })
  })

  it('a touch that never answers holds the reload only for its time limit; a hung page does not hold it at all', async () => {
    const h = setup()
    h.fake.hang(true)
    h.mode.choose('phone')
    expect(h.fake.calls).toEqual(['touch true', 'identity phone'])
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS - 1)
    expect(h.outcomes).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.outcomes).toHaveLength(1)
    expect(mockLogger.debug).toHaveBeenCalledWith('Browser tab device touch not sent', expect.objectContaining({ on: true, error: 'TimeoutError' }))
    const hung = setup()
    hung.fake.hang(true)
    hung.fake.probe.isHung = true
    hung.mode.choose('phone')
    expect(hung.fake.calls).toEqual(['touch true', 'identity phone'])
    expect(hung.outcomes).toHaveLength(1)
  })

  it('a choice while touch is still out joins that reload: one reload, with the newest choice, its touch and its identity', async () => {
    const h = setup()
    h.fake.hold(true)
    h.mode.choose('phone')
    h.mode.choose('full')
    // The join changed the chosen touch and identity back: they go at once, after the first.
    expect(h.fake.calls).toEqual(['touch true', 'identity phone', 'touch false', 'identity desktop'])
    h.fake.hold(false)
    h.fake.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.outcomes).toHaveLength(1)
    h.mode.navigationStarted()
    expect(h.mode).toMatchObject({ applied: 'full', chosen: 'full', reloading: false })
  })

  it('Stay after a choice that changed touch and the identity sets the applied preset\'s touch and identity again', async () => {
    const h = setup()
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(0)
    const outcome = h.outcomes.at(-1)!
    outcome.shown()
    outcome.stay()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode).toMatchObject({ applied: 'full', chosen: 'full' })
    expect(h.fake.calls).toEqual(['touch true', 'identity phone', 'touch false', 'identity desktop'])
  })

  it('no session: the reload goes out at once, with nothing sent', () => {
    const h = setup()
    ;(h.fake.port as { attached: boolean }).attached = false
    h.mode.choose('phone')
    expect(h.outcomes).toHaveLength(1)
    expect(h.fake.calls).toEqual([])
  })

  it.each([
    ['phoneLandscape', 'phone'],
    ['tabletLandscape', 'tablet']
  ] as const)('%s by reload sends its own pinned base with the %s identity, read from the one profile', async (preset, identity) => {
    const h = setup()
    h.mode.choose(preset)
    await vi.advanceTimersByTimeAsync(0)
    h.mode.navigationStarted()
    expect(h.fake.calls).toEqual(['touch true', `identity ${identity}`, 'reset', `metrics ${preset} 1.000`, `identity ${identity}`, 'touch true', 'safeArea'])
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes).toEqual([{ device: DEVICE_PROFILES[preset] }])
  })

  it('Full width sends the desktop identity last and never an empty one', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    await applyByReload(h, 'full')
    // Touch and the desktop identity go before the reload; then every value, the desktop identity last.
    expect(h.fake.calls).toEqual(['touch false', 'identity desktop', 'reset', 'clear', 'touch false', 'safeArea', 'identity desktop'])
    expect(h.modes.at(-1)).toBe('full')
    expect(h.mode.snapshot().sentScale).toBeNull()
  })

  it('Full width is placed at the navigation start, before its values answered', async () => {
    const h = setup()
    await applyByReload(h, 'tablet')
    h.mode.choose('full')
    await vi.advanceTimersByTimeAsync(0)
    h.fake.calls.length = 0
    h.fake.hold(true)
    h.mode.navigationStarted()
    // Placed while every value is still out: a placement after them could land after the new document's first script.
    expect(h.modes.at(-1)).toBe('full')
    expect(h.fake.calls).toEqual(['reset', 'clear', 'touch false', 'safeArea', 'identity desktop'])
    h.fake.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes.at(-1)).toBe('full')
    expect(h.mode.drawnScale).toBe(1)
  })

  it('Stay through the outcome sends back only the identity sent before the reload and keeps the applied preset', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.mode.choose('tablet')
    await vi.advanceTimersByTimeAsync(0)
    const outcome = h.outcomes.at(-1)!
    outcome.shown()
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS * 2)
    outcome.stay()
    expect(h.mode.chosen).toBe('phone')
    expect(h.fake.calls).toEqual(['identity tablet', 'identity phone'])
  })

  it('prompt → did-stop-loading → Leave applies the new preset at the navigation start', async () => {
    const h = setup()
    h.mode.choose('tablet')
    await vi.advanceTimersByTimeAsync(0)
    const outcome = h.outcomes.at(-1)!
    outcome.shown()
    // did-stop-loading reaches only the tab; the pending choice stays.
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS * 2)
    expect(h.mode.chosen).toBe('tablet')
    outcome.repeated()
    h.mode.navigationStarted()
    expect(h.mode.applied).toBe('tablet')
  })

  it('POST result: no navigation start within the timer applies in place – abandons the reload, sends, places, resets zoom, verifies', async () => {
    const h = setup()
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
    expect(h.abandoned).toHaveBeenCalledTimes(1)
    expect(h.mode.applied).toBe('phone')
    expect(h.modes).toEqual([{ device: PHONE }])
    expect(h.page.resetZoom).toHaveBeenCalledTimes(1)
    expect(h.fake.calls.slice(0, 7)).toEqual(['touch true', 'identity phone', 'reset', 'metrics phone 1.000', 'identity phone', 'touch true', 'safeArea'])
    expect(h.fake.calls).toContain('facts')
    // A reload that started is not abandoned.
    const started = setup()
    started.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(0)
    started.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
    expect(started.abandoned).not.toHaveBeenCalled()
  })

  it('POST result: the verify after the in-place apply counts even though the placement changed the scale – two mismatches fall back', async () => {
    const h = setup()
    h.fake.setFacts({ ...PHONE_FACTS, screenWidth: 1920 })
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls.filter((c) => c === 'facts')).toHaveLength(2)
    expect(h.mode.snapshot()).toMatchObject({ mechanism: 'desktop-fit', fallbackReason: 'verify', deviceNote: 'widthOnly' })
  })

  it('dormant: an empty tab or an error page applies at once with no reload; the next navigation start sends', async () => {
    const h = setup({ erfanaPage: true, hasDocument: false })
    h.mode.choose('phone')
    expect(h.outcomes).toEqual([])
    expect(h.mode.applied).toBe('phone')
    expect(h.modes).toEqual([{ device: PHONE }])
    expect(h.fake.calls).toEqual([])
    expect(h.mode.needsBlankFirst()).toBe(true)
    await h.mode.primeFirstDocument()
    expect(h.fake.calls).toEqual(['reset', 'metrics phone 0.500', 'identity phone', 'touch true', 'safeArea'])
    h.setErfanaPage(false)
    h.setErrorPage(true)
    h.mode.choose('tablet')
    expect(h.outcomes).toEqual([])
    h.fake.calls.length = 0
    h.mode.navigationStarted()
    expect(h.fake.calls[1]).toBe('metrics tablet 0.500')
    h.setDocument(true)
    expect(h.mode.needsBlankFirst()).toBe(false)
  })

  it('primes nothing at Full width', async () => {
    const h = setup({ hasDocument: false })
    expect(h.mode.needsBlankFirst()).toBe(false)
    await h.mode.primeFirstDocument()
    expect(h.fake.calls).toEqual([])
  })
})

describe('PageDeviceMode – fit and drawing', () => {
  it('throttles the scale to one send per 50 ms with a trailing exact value', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    for (const scale of [0.6, 0.61, 0.62, 0.63]) h.mode.placement({ kind: 'device', scale })
    expect(h.fake.calls).toEqual(['metrics phone 0.600'])
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls).toEqual(['metrics phone 0.600', 'metrics phone 0.630'])
    // The same scale again sends nothing.
    h.mode.placement({ kind: 'device', scale: 0.63 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls).toHaveLength(2)
  })

  it('queues the scale while frozen and sends the latest on unfreeze', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.mode.setFrozen(true)
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    h.mode.placement({ kind: 'device', scale: 0.7 })
    h.mode.placement({ kind: 'device', scale: 0.4 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS * 2)
    expect(h.fake.calls).toEqual([])
    h.mode.setFrozen(false)
    expect(h.fake.calls).toEqual(['metrics phone 0.400'])
  })

  it('at Full width a placement sends nothing', async () => {
    const h = setup()
    h.mode.placement({ kind: 'device', scale: 0.3 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls).toEqual([])
  })
})

describe('PageDeviceMode – reliability', () => {
  it('two counted timeouts fall back in order: clear sends, then the width-only fit, then the note', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    h.fake.calls.length = 0
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    // First timeout re-sends; the second falls back.
    expect(h.fake.calls.filter((c) => c === 'reset')).toHaveLength(2)
    h.fake.hang(false)
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.mode.mechanism).toBe('desktop-fit')
    expect(h.mode.deviceNote).toBe('widthOnly')
    const tail = h.fake.calls.slice(-3)
    expect(tail).toEqual(['clear', 'touch false', 'identity desktop'])
    expect(h.modes.at(-1)).toEqual({ width: 390 })
    expect(h.contents.enableDeviceEmulation).toHaveBeenCalledTimes(1)
    expect(h.stateChanged).toHaveBeenCalled()
    // A commit applies the width-only fit again; touch is off for new frames.
    h.mode.committed()
    expect(h.contents.enableDeviceEmulation).toHaveBeenCalledTimes(2)
    expect(h.fake.startTouch()).toBe(false)
  })

  it('timeouts are not counted while hung, in a dialog (probe suspended), frozen or before a document', async () => {
    for (const make of [
      (h: ReturnType<typeof setup>) => (h.fake.probe.isHung = true),
      (h: ReturnType<typeof setup>) => (h.fake.probe.isRunning = false),
      (h: ReturnType<typeof setup>) => h.mode.setFrozen(true),
      (h: ReturnType<typeof setup>) => h.setDocument(false)
    ]) {
      const h = setup()
      await applyByReload(h, 'phone')
      make(h)
      h.fake.hang(true)
      for (let i = 0; i < 3; i++) h.mode.navigationStarted()
      await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS * 3)
      expect(h.mode.mechanism).toBe('device')
    }
  })

  it('a timeout of an older generation is dropped: a newer apply in between keeps device mode', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    h.fake.hang(false)
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS * 2)
    expect(h.mode.snapshot()).toMatchObject({ mechanism: 'device', fallbackReason: null })
    expect(h.fake.calls.filter((c) => c === 'reset')).toHaveLength(3)
  })

  it('a scale change does not drop an apply timeout in flight: it still counts and re-sends', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    h.fake.calls.length = 0
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    h.fake.hang(false)
    h.mode.placement({ kind: 'device', scale: 0.3 })
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    // The counted timeout re-sent the apply.
    expect(h.fake.calls.filter((c) => c === 'reset')).toHaveLength(2)
    expect(h.mode.mechanism).toBe('device')
  })

  it('the verify after a commit: a match keeps device mode; two mismatches fall back', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.committed()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode.mechanism).toBe('device')
    h.fake.setFacts({ ...PHONE_FACTS, screenWidth: 1920 })
    h.mode.committed()
    // The first mismatch re-sends and verifies again; the second falls back.
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls.filter((c) => c === 'facts')).toHaveLength(3)
    expect(h.mode.mechanism).toBe('desktop-fit')
    expect(h.mode.snapshot()).toMatchObject({ fallbackReason: 'verify', deviceNote: 'widthOnly' })
  })

  it('a retry at the navigation start disables the width fit first; the note clears only after a matching verify', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.setFacts(null)
    h.mode.committed()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode.mechanism).toBe('desktop-fit')
    h.fake.setFacts(PHONE_FACTS)
    h.fake.calls.length = 0
    h.mode.navigationStarted()
    expect(h.contents.disableDeviceEmulation).toHaveBeenCalled()
    expect(h.mode.mechanism).toBe('device')
    expect(h.mode.deviceNote).toBe('widthOnly')
    // A resize between the commit and the verify's answer does not drop it.
    h.mode.placement({ kind: 'device', scale: 0.3 })
    h.mode.committed()
    h.mode.placement({ kind: 'device', scale: 0.35 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.mode.deviceNote).toBeUndefined()
  })

  it('a debugger detach falls back for the tab\'s life; a tab without a session is width only at Phone', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.detach()
    expect(h.mode.snapshot()).toMatchObject({ mechanism: 'desktop-fit', detachedForLife: true, fallbackReason: 'detached' })
    h.mode.navigationStarted()
    expect(h.mode.mechanism).toBe('desktop-fit')
    const noSession = new PageDeviceMode({
      contents: h.contents,
      frame: { setMode: vi.fn(), currentFit: null, placedDevice: null },
      clock: TIMER_CLOCK,
      reloadForPreset: vi.fn(),
      hasDocument: () => true,
      erfanaPage: () => false,
      stateChanged: vi.fn()
    })
    noSession.connectCdp(null)
    noSession.choose('phone')
    noSession.navigationStarted()
    expect(noSession.snapshot()).toMatchObject({ mechanism: 'desktop-fit', deviceNote: 'widthOnly', fallbackReason: 'noSession' })
  })

  it('DevTools: opening sends nothing; closing clears the metrics before setting them, then touch and identity, then verifies', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.mode.devToolsChanged(true)
    h.mode.navigationStarted()
    h.mode.placement({ kind: 'device', scale: 0.25 })
    expect(h.fake.calls).toEqual([])
    h.mode.devToolsChanged(false)
    await vi.advanceTimersByTimeAsync(0)
    // The verify reads the facts only once the metrics are set again: read after the clear alone, they mismatch.
    expect(h.fake.calls).toEqual(['clear', 'touch true', 'identity phone', 'metrics phone 0.250', 'reset', 'facts'])
    expect(h.mode.snapshot()).toMatchObject({ mechanism: 'device', fallbackReason: null })
  })

  it('devTools close while frozen sends nothing until the unfreeze, then re-asserts and verifies', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.devToolsChanged(true)
    h.mode.setFrozen(true)
    h.fake.calls.length = 0
    h.mode.devToolsChanged(false)
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.fake.calls).toEqual([])
    h.mode.setFrozen(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual(['clear', 'touch true', 'identity phone', 'metrics phone 0.500', 'reset', 'facts'])
  })

  it('reads no verify facts while frozen', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.setFrozen(true)
    h.fake.calls.length = 0
    h.mode.committed()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.fake.calls).toEqual([])
  })

  it('sends no scale while DevTools is open: neither the throttled trailing value nor a timed-out resend', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    h.mode.placement({ kind: 'device', scale: 0.6 })
    h.mode.placement({ kind: 'device', scale: 0.61 })
    expect(h.fake.calls).toEqual(['metrics phone 0.600'])
    // The trailing value's timer is armed; DevTools opens before it fires.
    h.mode.devToolsChanged(true)
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls).toEqual(['metrics phone 0.600'])
    // A scale send that timed out is not re-sent while DevTools is open.
    const t = setup()
    await applyByReload(t, 'phone')
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    t.fake.hang(true)
    t.fake.calls.length = 0
    t.mode.placement({ kind: 'device', scale: 0.4 })
    t.mode.devToolsChanged(true)
    t.fake.hang(false)
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(t.fake.calls).toEqual(['metrics phone 0.400'])
  })

  it('an error page or Erfana page starting to show resets the counted timeouts (dormant)', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    // One counted timeout so far; the load fails and its error page shows.
    h.setErrorPage(true)
    h.mode.erfanaPageMayShow()
    h.setErrorPage(false)
    h.mode.erfanaPageMayShow()
    // Without the reset, the re-send's timeout would be the second and fall back.
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.mode.mechanism).toBe('device')
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.mode.mechanism).toBe('desktop-fit')
  })

  it('maps page CSS px to view DIP with the zoom times the drawn scale', async () => {
    const h = setup()
    expect(h.mode.viewPerCssPx()).toBe(1)
    await applyByReload(h, 'phone')
    expect(h.mode.viewPerCssPx()).toBe(0.5)
  })

  it('the timeout fault makes later sends never settle (counted), and the detach fault runs the real detach', async () => {
    const h = setup()
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    expect(() => h.mode.injectFault('timeout')).toThrow('e2e builds only')
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
    await applyByReload(h, 'phone')
    h.mode.injectFault('timeout')
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS * 3)
    expect(h.mode.snapshot().fallbackReason).toBe('timeout')
    const d = setup()
    await applyByReload(d, 'tablet')
    d.mode.injectFault('detach')
    expect(d.mode.snapshot().fallbackReason).toBe('detached')
    vi.unstubAllGlobals()
  })

  it('after dispose nothing runs', async () => {
    const h = setup()
    h.mode.dispose()
    h.mode.choose('phone')
    expect(h.outcomes).toEqual([])
  })
})

describe('PageDeviceMode drawn scale (#499 AC-012: input maps with the scale the page answered)', () => {
  it('follows the answered metrics, not the placement: a narrower placement counts only once its metrics are answered', async () => {
    const h = setup()
    await applyByReload(h, 'tablet')
    expect(h.mode.drawnScale).toBe(0.5)
    h.fake.hang(true)
    h.mode.placement({ kind: 'device', scale: 0.4 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls).toContain('metrics tablet 0.400')
    expect(h.mode.snapshot()).toMatchObject({ sentScale: 0.4, answeredScale: 0.5 })
    expect(h.mode.drawnScale).toBe(0.5)
  })

  it('takes a new answer with a state change, and only the newest send’s answer', async () => {
    const h = setup()
    await applyByReload(h, 'tablet')
    h.stateChanged.mockClear()
    h.mode.placement({ kind: 'device', scale: 0.4 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.mode.drawnScale).toBe(0.4)
    expect(h.stateChanged).toHaveBeenCalled()
    h.mode.placement({ kind: 'device', scale: 0.3 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.mode.drawnScale).toBe(0.3)
  })

  it('is 1 at Full width once the metrics are cleared, and the width-only shrink under width only', async () => {
    const h = setup()
    await applyByReload(h, 'tablet')
    await applyByReload(h, 'full')
    expect(h.mode.snapshot().answeredScale).toBeNull()
    expect(h.mode.drawnScale).toBe(1)
    const w = setup()
    w.mode.connectCdp(null)
    await applyByReload(w, 'phone')
    expect(w.mode.mechanism).toBe('desktop-fit')
    expect(w.mode.drawnScale).toBe(0.5)
  })
})

describe('PageDeviceMode without touch emulation (the <webview> engine until fix 5 is measured, engine plan A5)', () => {
  it('Phone sends touch off – before the reload, in the apply and to attaching frames – and still verifies as a match', async () => {
    const h = setup({ touchEmulation: false })
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(0)
    h.mode.navigationStarted()
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.mode.mechanism).toBe('device')
    expect(h.fake.calls).toContain('touch false')
    expect(h.fake.calls).not.toContain('touch true')
    expect(h.fake.startTouch()).toBe(false)
    // The page reports no touch points: the verify does not count that as a mismatch.
    h.fake.setFacts({ ...PHONE_FACTS, maxTouchPoints: 0 })
    h.mode.committed()
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    expect(h.mode.snapshot()).toMatchObject({ touchEmulation: false, lastVerify: { match: true }, fallbackReason: null })
  })

  it('pick mode ending does not turn touch on, and the capture names the device without touch', async () => {
    const h = setup({ touchEmulation: false })
    await applyByReload(h, 'phone')
    await h.mode.setTouchSuspended(true)
    await h.mode.setTouchSuspended(false)
    expect(h.fake.calls).not.toContain('touch true')
    expect(h.fake.startTouch()).toBe(false)
    expect((await h.mode.captureDevice(600)).device).toMatchObject({ kind: 'device', name: PHONE.deviceName, touch: false })
  })

  it('by default touch is emulated and the capture device has no touch field', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    expect(h.mode.snapshot().touchEmulation).toBe(true)
    expect((await h.mode.captureDevice(600)).device).not.toHaveProperty('touch')
  })
})

describe('PageDeviceMode pick mode (#499 plan § 1.9) and capture facts (§ 1.6)', () => {
  it('turns touch off while picking and back on, frames attaching meanwhile get none, and the verify skips touch points', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    await h.mode.setTouchSuspended(true)
    expect(h.fake.calls).toEqual(['touch false'])
    expect(h.fake.startTouch()).toBe(false)
    expect(h.mode.snapshot().touchSuspended).toBe(true)
    await h.mode.setTouchSuspended(true)
    expect(h.fake.calls).toEqual(['touch false'])
    await h.mode.setTouchSuspended(false)
    expect(h.fake.calls).toEqual(['touch false', 'touch true'])
    expect(h.fake.startTouch()).toBe(true)
  })

  it('a preset chosen during pick mode turns touch back on at once, so the next document gets it', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    await h.mode.setTouchSuspended(true)
    h.fake.calls.length = 0
    h.mode.choose('tablet')
    expect(h.mode.snapshot().touchSuspended).toBe(false)
    expect(h.page.endPick).toHaveBeenCalled()
    h.mode.navigationStarted()
    expect(h.fake.calls).toContain('touch true')
    expect(h.fake.calls).not.toContain('touch false')
    expect(h.fake.startTouch()).toBe(true)
  })

  it('sends no touch outside device mode, and a hung send resolves at the time limit without counting', async () => {
    const full = setup()
    await full.mode.setTouchSuspended(true)
    expect(full.fake.calls).toEqual([])
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    const done = h.mode.setTouchSuspended(true)
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    await expect(done).resolves.toBeUndefined()
    expect(h.mode.snapshot().fallbackReason).toBeNull()
  })

  it('records the profile and the page’s own ratio; desktop at Full width; width only after the fallback', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    await expect(h.mode.captureDevice(600)).resolves.toEqual({
      device: { kind: 'device', name: 'iPhone 12 Pro', orientation: 'portrait', width: 390, height: 844, pixelRatio: 3 },
      pageDevicePixelRatio: 3,
      record: { kind: 'preset', name: 'Phone width' },
      mismatch: false
    })
    h.fake.setFacts(null)
    await expect(h.mode.captureDevice(600)).resolves.toMatchObject({ pageDevicePixelRatio: null, record: { kind: 'preset', name: 'Phone width' } })
    const full = setup()
    full.fake.setFacts({ ...PHONE_FACTS, innerWidth: 600 })
    await expect(full.mode.captureDevice(600)).resolves.toMatchObject({ device: { kind: 'desktop' }, record: { kind: 'preset', name: 'Full width' } })
    const w = setup()
    w.mode.connectCdp(null)
    await applyByReload(w, 'phone')
    await expect(w.mode.captureDevice(600)).resolves.toEqual({
      device: { kind: 'widthOnly' },
      pageDevicePixelRatio: 3,
      record: { kind: 'preset', name: 'Phone width' },
      mismatch: false
    })
  })

  it('#499 addition: the capture names the orientation; a DevTools rotate of the applied device records the partner and its device, and re-asserts after the pick', async () => {
    const h = setup()
    await applyByReload(h, 'phoneLandscape')
    const landscape = { ...PHONE_FACTS, screenWidth: 844, screenHeight: 390, innerWidth: 980, innerHeight: 453 }
    h.fake.setFacts(landscape)
    await expect(h.mode.captureDevice(600)).resolves.toEqual({
      device: { kind: 'device', name: 'iPhone 12 Pro', orientation: 'landscape', width: 844, height: 390, pixelRatio: 3 },
      pageDevicePixelRatio: 3,
      record: { kind: 'preset', name: 'Phone landscape' },
      mismatch: false
    })
    // DevTools turns it back to vertical: Phone width and the portrait device, a mismatch to set right after the pick.
    h.mode.devToolsChanged(true)
    h.fake.setFacts({ ...PHONE_FACTS, innerWidth: 980, innerHeight: 2121 })
    await expect(h.mode.captureDevice(600)).resolves.toEqual({
      device: { kind: 'device', name: 'iPhone 12 Pro', orientation: 'portrait', width: 390, height: 844, pixelRatio: 3 },
      pageDevicePixelRatio: 3,
      record: { kind: 'preset', name: 'Phone width' },
      mismatch: true
    })
  })

  it('025-FR-013: a DevTools device other than the preset’s records none and the page size; the same one records the preset', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.devToolsChanged(true)
    h.fake.setFacts({ screenWidth: 412, screenHeight: 915, devicePixelRatio: 2.625, userAgent: 'Pixel 7 UA', maxTouchPoints: 5, innerWidth: 412, innerHeight: 915 })
    await expect(h.mode.captureDevice(600)).resolves.toMatchObject({ device: { kind: 'devTools' }, record: { kind: 'none', width: 412, height: 915 }, mismatch: true })
    // DevTools' iPhone 12 Pro is Erfana's Phone: the preset, even with innerWidth set by the page's viewport tag.
    h.fake.setFacts({ ...PHONE_FACTS, innerWidth: 980, innerHeight: 2121 })
    await expect(h.mode.captureDevice(600)).resolves.toMatchObject({ device: { kind: 'device' }, record: { kind: 'preset', name: 'Phone width' }, mismatch: false })
    // Full width keeps the width check against the panel.
    const full = setup()
    full.fake.setFacts({ ...PHONE_FACTS, innerWidth: 600, innerHeight: 500 })
    await expect(full.mode.captureDevice(600)).resolves.toMatchObject({ record: { kind: 'preset', name: 'Full width' } })
    full.fake.setFacts({ ...PHONE_FACTS, innerWidth: 412, innerHeight: 915 })
    await expect(full.mode.captureDevice(600)).resolves.toMatchObject({ record: { kind: 'none', width: 412, height: 915 } })
  })

  it('after a pick whose facts mismatched, re-asserts once with DevTools closed – clear then set, no page-scale reset; never while open', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.setFacts({ ...PHONE_FACTS, screenWidth: 412 })
    await h.mode.setTouchSuspended(true)
    await h.mode.captureDevice(600)
    expect(h.mode.snapshot().captureMismatch).toBe(true)
    h.fake.setFacts(PHONE_FACTS)
    h.fake.calls.length = 0
    await h.mode.setTouchSuspended(false)
    h.mode.pickEnded()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual(['touch true', 'clear', 'touch true', 'identity phone', 'metrics phone 0.500', 'facts'])
    expect(h.fake.calls).not.toContain('reset')
    // Once only: the next pick end with matching facts sends nothing.
    h.fake.calls.length = 0
    h.mode.pickEnded()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual([])
    // While DevTools is open: nothing, the touch change included (the close re-asserts it).
    h.mode.devToolsChanged(true)
    h.fake.setFacts({ ...PHONE_FACTS, screenWidth: 412 })
    await h.mode.setTouchSuspended(true)
    await h.mode.captureDevice(600)
    h.fake.calls.length = 0
    await h.mode.setTouchSuspended(false)
    h.mode.pickEnded()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual([])
  })

  it('reads no facts while frozen, and a read that hangs ends at the time limit with the ratio unknown', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.setFrozen(true)
    h.fake.calls.length = 0
    await expect(h.mode.captureDevice(600)).resolves.toMatchObject({ pageDevicePixelRatio: null })
    expect(h.fake.calls).toEqual([])
    h.mode.setFrozen(false)
    h.fake.hang(true)
    const read = h.mode.captureDevice(600)
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    await expect(read).resolves.toMatchObject({ pageDevicePixelRatio: null })
  })
})

describe('PageDeviceMode device-size screenshot (#499 plan § 3)', () => {
  it('captures under device mode only, never while frozen', async () => {
    const full = setup()
    await expect(full.mode.deviceScreenshot()).resolves.toBeNull()
    expect(full.fake.calls).not.toContain('screenshot')
    const h = setup()
    await applyByReload(h, 'phone')
    await expect(h.mode.deviceScreenshot()).resolves.toEqual(new Uint8Array([1, 2, 3]))
    h.mode.setFrozen(true)
    h.fake.calls.length = 0
    await expect(h.mode.deviceScreenshot()).resolves.toBeNull()
    expect(h.fake.calls).toEqual([])
  })

  it('gives up at the time limit, so the capture keeps the view-size image', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    const shot = h.mode.deviceScreenshot()
    await vi.advanceTimersByTimeAsync(DEVICE_SCREENSHOT_TIMEOUT_MS)
    await expect(shot).resolves.toBeNull()
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('view-size image'), expect.anything())
  })

  it('on Linux the first timeout gives the device screenshot up for the tab: later captures keep the view-size image at once', async () => {
    const h = setup({ platform: 'linux' })
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    const first = h.mode.deviceScreenshot()
    await vi.advanceTimersByTimeAsync(DEVICE_SCREENSHOT_TIMEOUT_MS)
    await expect(first).resolves.toBeNull()
    expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('later captures of this tab keep the view-size image'))
    // Paid once: the next capture neither asks nor waits, even once the page answers again.
    h.fake.hang(false)
    h.fake.calls.length = 0
    let settled = false
    const second = h.mode.deviceScreenshot().finally(() => (settled = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toBe(true)
    await expect(second).resolves.toBeNull()
    expect(h.fake.calls).not.toContain('screenshot')
    expect(mockLogger.info.mock.calls.filter(([message]) => String(message).includes('later captures of this tab'))).toHaveLength(1)
    // Per tab: another tab still takes its own device screenshot.
    const other = setup({ platform: 'linux' })
    await applyByReload(other, 'phone')
    await expect(other.mode.deviceScreenshot()).resolves.toEqual(new Uint8Array([1, 2, 3]))
  })

  it('on Linux a screenshot that fails without timing out does not give it up', async () => {
    const h = setup({ platform: 'linux' })
    await applyByReload(h, 'phone')
    const capture = h.fake.port.captureScreenshot
    h.fake.port.captureScreenshot = () => Promise.reject(new Error('refused'))
    await expect(h.mode.deviceScreenshot()).resolves.toBeNull()
    h.fake.port.captureScreenshot = capture
    await expect(h.mode.deviceScreenshot()).resolves.toEqual(new Uint8Array([1, 2, 3]))
  })

  it.each(['darwin', 'win32'] as const)('on %s a timeout gives nothing up: the next capture asks again', async (platform) => {
    const h = setup({ platform })
    await applyByReload(h, 'phone')
    h.fake.hang(true)
    const first = h.mode.deviceScreenshot()
    await vi.advanceTimersByTimeAsync(DEVICE_SCREENSHOT_TIMEOUT_MS)
    await expect(first).resolves.toBeNull()
    h.fake.hang(false)
    await expect(h.mode.deviceScreenshot()).resolves.toEqual(new Uint8Array([1, 2, 3]))
  })

  it('the screenshotTimeout fault hangs the device screenshot only: the capture falls back at 3 s, other sends still answer', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    expect(() => h.mode.injectFault('screenshotTimeout')).toThrow('e2e builds only')
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
    h.mode.injectFault('screenshotTimeout')
    let settled = false
    const shot = h.mode.deviceScreenshot().finally(() => (settled = true))
    await vi.advanceTimersByTimeAsync(DEVICE_SCREENSHOT_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(shot).resolves.toBeNull()
    // The facts read is not faulted: the capture's device is still read.
    await expect(h.mode.captureDevice(195)).resolves.toMatchObject({ device: { kind: 'device' } })
    expect(h.mode.snapshot()).toMatchObject({ mechanism: 'device', fallbackReason: null })
    vi.unstubAllGlobals()
  })
})

describe('factsMatch, the verify rule (#499 plan § 1.5)', () => {
  const phone = DEVICE_PROFILES.phone
  const facts: DeviceFacts = {
    screenWidth: 390,
    screenHeight: 844,
    devicePixelRatio: 3,
    userAgent: phone.userAgent,
    maxTouchPoints: 1,
    innerWidth: 390,
    innerHeight: 844
  } as DeviceFacts

  it('holds at a page zoom that leaves the emulated ratio as it is (measured, #499 Z1) and at one that scales it', () => {
    expect(factsMatch(phone, facts, 1.1, false)).toBe(true)
    expect(factsMatch(phone, { ...facts, devicePixelRatio: 3.3 }, 1.1, false)).toBe(true)
  })

  it('fails on another ratio, screen, user agent or – unless touch is suspended – touch points', () => {
    expect(factsMatch(phone, { ...facts, devicePixelRatio: 2.625 }, 1.1, false)).toBe(false)
    expect(factsMatch(phone, { ...facts, screenWidth: 412 }, 1, false)).toBe(false)
    expect(factsMatch(phone, { ...facts, userAgent: 'desktop' }, 1, false)).toBe(false)
    expect(factsMatch(phone, { ...facts, maxTouchPoints: 0 }, 1, false)).toBe(false)
    expect(factsMatch(phone, { ...facts, maxTouchPoints: 0 }, 1, true)).toBe(true)
    expect(factsMatch(phone, null, 1, false)).toBe(false)
  })
})

describe('PageDeviceMode – rotation in place (#499 addition)', () => {
  const LANDSCAPE_FACTS: DeviceFacts = { ...PHONE_FACTS, screenWidth: 844, screenHeight: 390, innerWidth: 844, innerHeight: 390 }

  it('places, then sends one metrics of the partner base at the new scale, the page-scale reset after it and the same identity; then verifies', async () => {
    const placedAtCall: number[] = []
    const h = setup({ onMode: () => placedAtCall.push(h.fake.calls.length) })
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    placedAtCall.length = 0
    h.fake.setFacts(LANDSCAPE_FACTS)
    const before = h.mode.snapshot()
    h.mode.choose('phoneLandscape')
    // The placement went first: no send was out when the frame took the landscape box.
    expect(placedAtCall).toEqual([0])
    expect(h.modes.at(-1)).toEqual({ device: DEVICE_PROFILES.phoneLandscape })
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual(['metrics phoneLandscape 0.400', 'identity phone', 'reset', 'facts'])
    // No reload, no zoom reset, no touch or safe area re-sent.
    expect(h.outcomes).toHaveLength(1)
    expect(h.page.resetZoom).toHaveBeenCalledTimes(1)
    const after = h.mode.snapshot()
    expect(after).toMatchObject({ applied: 'phoneLandscape', chosen: 'phoneLandscape', sentScale: 0.4, rotationsInPlace: before.rotationsInPlace + 1 })
    expect(after.metricsSent).toBe(before.metricsSent + 1)
    expect(after.lastRotateSentAt).not.toBeNull()
    // The verify read the landscape facts against the landscape profile.
    expect(after.lastVerify).toMatchObject({ generation: after.generation, match: true })
    expect(h.page.endPick).toHaveBeenCalled()
  })

  it('a rotation whose facts still show the portrait screen is a mismatch, and re-sends every value', async () => {
    const h = setup()
    await applyByReload(h, 'tablet')
    h.fake.calls.length = 0
    h.fake.setFacts({ ...PHONE_FACTS, screenWidth: 768, screenHeight: 1024, devicePixelRatio: 2, userAgent: DEVICE_PROFILES.tablet.userAgent })
    h.mode.choose('tabletLandscape')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode.snapshot().lastVerify).toMatchObject({ match: false })
    expect(h.fake.calls).toContain('metrics tabletLandscape 0.400')
    expect(h.fake.calls.filter((c) => c === 'safeArea')).toHaveLength(1)
  })

  it('counts rotations only: a reload apply, a re-assert, a scale change and a full in-place apply add none', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    expect(h.mode.snapshot().rotationsInPlace).toBe(0)
    h.mode.devToolsChanged(true)
    h.mode.devToolsChanged(false)
    h.mode.placement({ kind: 'device', scale: 0.3 })
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.mode.snapshot().rotationsInPlace).toBe(0)
    // DevTools open: applied and placed, nothing sent (DevTools owns the page) – no rotate, no metrics, no verify.
    h.mode.devToolsChanged(true)
    h.fake.setFacts(LANDSCAPE_FACTS)
    await vi.advanceTimersByTimeAsync(0)
    const openSent = h.mode.snapshot().metricsSent
    h.fake.calls.length = 0
    h.mode.choose('phoneLandscape')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode.snapshot()).toMatchObject({ applied: 'phoneLandscape', rotationsInPlace: 0, metricsSent: openSent })
    expect(h.fake.calls).toEqual([])
    expect(h.modes.at(-1)).toEqual({ device: DEVICE_PROFILES.phoneLandscape })
    expect(h.outcomes).toHaveLength(1)
    // Closed with the landscape values in force: a clean state, so the next rotation is the slim one.
    h.mode.devToolsChanged(false)
    await vi.advanceTimersByTimeAsync(0)
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode.snapshot().rotationsInPlace).toBe(1)
  })

  it('a rotation while frozen is placed now and sent on unfreeze', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.mode.setFrozen(true)
    h.fake.calls.length = 0
    h.mode.choose('phoneLandscape')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes.at(-1)).toEqual({ device: DEVICE_PROFILES.phoneLandscape })
    expect(h.fake.calls).toEqual([])
    h.fake.setFacts(LANDSCAPE_FACTS)
    h.mode.setFrozen(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.fake.calls).toEqual(['metrics phoneLandscape 0.400', 'identity phone', 'reset', 'facts'])
    expect(h.mode.snapshot().rotationsInPlace).toBe(1)
  })

  it('L-1 a rotation while the view is out sends the full in-place apply, not the slim rotate at the old fit scale', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    const before = h.mode.snapshot()
    h.setViewOut(true)
    h.fake.calls.length = 0
    h.fake.setFacts(LANDSCAPE_FACTS)
    h.mode.choose('phoneLandscape')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.modes.at(-1)).toEqual({ device: DEVICE_PROFILES.phoneLandscape })
    expect(h.fake.calls).toEqual(['reset', 'metrics phoneLandscape 0.500', 'identity phone', 'touch true', 'safeArea', 'facts'])
    expect(h.mode.snapshot().rotationsInPlace).toBe(before.rotationsInPlace)
    expect(h.mode.snapshot().lastVerify).toMatchObject({ match: true })
    // Back in the window at the turned device: the placement's scale goes out.
    h.setViewOut(false)
    h.fake.calls.length = 0
    h.mode.choose('phone')
    await vi.advanceTimersByTimeAsync(SCALE_THROTTLE_MS)
    expect(h.fake.calls[0]).toBe('metrics phone 0.500')
    expect(h.mode.snapshot().rotationsInPlace).toBe(before.rotationsInPlace + 1)
  })

  it('a counted timeout of the rotation resends every value (sendAll)', async () => {
    const h = setup()
    await applyByReload(h, 'phone')
    h.fake.calls.length = 0
    h.fake.hang(true)
    h.mode.choose('phoneLandscape')
    await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
    h.fake.hang(false)
    const resent = h.fake.calls.slice(h.fake.calls.indexOf('identity phone') + 1)
    expect(resent).toEqual(expect.arrayContaining(['reset', 'metrics phoneLandscape 0.400', 'identity phone', 'touch true', 'safeArea']))
  })

  it('reports a preset reload in flight', () => {
    const h = setup()
    expect(h.mode.reloading).toBe(false)
    h.mode.choose('phone')
    expect(h.mode.reloading).toBe(true)
    h.mode.navigationStarted()
    expect(h.mode.reloading).toBe(false)
  })

  it('a reload whose navigation starts inside the reload call applies at once: the next choice has no reload to join and starts its own', async () => {
    const h = setup({ startsInsideReload: true })
    // Each choice changes touch: its reload goes out once touch answered.
    h.mode.choose('tablet')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.mode).toMatchObject({ applied: 'tablet', chosen: 'tablet', reloading: false })
    h.mode.choose('full')
    await vi.advanceTimersByTimeAsync(0)
    h.mode.choose('tablet')
    await vi.advanceTimersByTimeAsync(0)
    // Each choice reloads; the last one wins (the e2e makes the join window with a leave prompt).
    expect(h.outcomes).toHaveLength(3)
    expect(h.mode).toMatchObject({ applied: 'tablet', chosen: 'tablet', reloading: false })
  })
})
