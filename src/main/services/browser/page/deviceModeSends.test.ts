// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * DeviceModeSends: the e2e `timeout` fault is planted only in an e2e build
 * (SEC-L3), as `BrowserCdpSession.detachForTest` is.
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import { DEVICE_PROFILES, type DeviceProfile } from '../../../../shared/browser/deviceProfiles'
import type { DeviceEmulationPort } from '../cdp/cdpDeviceEmulation'
import { DEVICE_COMMAND_TIMEOUT_MS, DeviceModeSends, type DeviceSendsHost } from './deviceModeSends'
import { INITIAL_DEVICE_MODE_STATE, type DeviceModeState } from './deviceModeState'

function sends(): DeviceModeSends {
  return new DeviceModeSends({
    clock: createManualClock(0),
    port: () => null,
    state: () => INITIAL_DEVICE_MODE_STATE,
    profile: () => null,
    isDevice: () => false,
    dormant: () => false,
    touchSuspended: () => false,
    hasDocument: () => true,
    timedOut: vi.fn(),
    answered: vi.fn(),
    isDisposed: () => false
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('DeviceModeSends.plantTimeout', () => {
  it('throws outside an e2e build and leaves every send settling', async () => {
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    const s = sends()
    expect(() => s.plantTimeout()).toThrow('e2e builds only')
    await expect(s.faulted(Promise.resolve(7))).resolves.toBe(7)
  })

  it('in an e2e build makes a later send never settle', async () => {
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
    const s = sends()
    s.plantTimeout()
    const settled = vi.fn()
    void s.faulted(Promise.resolve(7)).then(settled)
    await Promise.resolve()
    await Promise.resolve()
    expect(settled).not.toHaveBeenCalled()
  })
})

describe('DeviceModeSends.rotate (#499 addition)', () => {
  function rig(options: { attached?: boolean; dormant?: boolean; frozen?: boolean; hang?: boolean; profile?: DeviceProfile } = {}) {
    const calls: string[] = []
    const answer = (name: string) => (): Promise<void> => {
      calls.push(name)
      return options.hang === true ? new Promise<void>(() => undefined) : Promise.resolve()
    }
    const port = {
      attached: options.attached ?? true,
      probe: { isRunning: true, isHung: false },
      resetPageScale: answer('reset'),
      setMetrics: (profile: string, scale: number) => answer(`metrics ${profile} ${scale}`)(),
      clearMetrics: answer('clear'),
      setSafeArea: answer('safeArea'),
      setIdentity: (id: string) => answer(`identity ${id}`)(),
      setTouch: (on: boolean) => answer(`touch ${on}`)()
    } as unknown as DeviceEmulationPort
    const state: DeviceModeState = { ...INITIAL_DEVICE_MODE_STATE, applied: 'phoneLandscape', frozen: options.frozen ?? false }
    const timedOut = vi.fn<DeviceSendsHost['timedOut']>()
    const host: DeviceSendsHost = {
      clock: { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms) as never, clearTimeout: (h) => clearTimeout(h as never) },
      port: () => port,
      state: () => state,
      profile: () => options.profile ?? DEVICE_PROFILES.phoneLandscape,
      isDevice: () => true,
      dormant: () => options.dormant ?? false,
      touchSuspended: () => false,
      hasDocument: () => true,
      timedOut,
      answered: vi.fn(),
      isDisposed: () => false
    }
    const sends = new DeviceModeSends(host)
    sends.lastScale = 0.4
    return { sends, calls, timedOut }
  }

  it('sends the metrics of the one profile it read, then the reset, and that profile\'s identity; counts it', async () => {
    const { sends, calls } = rig({ profile: DEVICE_PROFILES.tabletLandscape })
    const sent = sends.rotate(3)
    expect(sends.settled).toBe(sent)
    await sent
    expect(calls).toEqual(['metrics tabletLandscape 0.4', 'identity tablet', 'reset'])
    expect(sends.rotationsInPlace).toBe(1)
    expect(sends.metricsSent).toBe(1)
    expect(sends.lastRotateSentAt).not.toBeNull()
    expect(sends.sentScale).toBe(0.4)
  })

  it('SEC-L1 the metrics id and the identity have one source: a send pairs them only through one profile object', () => {
    const source = readFileSync(new URL('./deviceModeSends.ts', import.meta.url), 'utf8')
    // Every profile's metrics go through sendMetrics(port, profile) and its identity through profileSends only.
    expect(source.match(/\.setMetrics\(/g)).toHaveLength(1)
    expect(source.match(/\.setIdentity\(profile\.identity\)/g)).toHaveLength(1)
    expect(source).not.toMatch(/sendMetrics\(port, profile\.id\)/)
  })

  it.each([
    ['detached', { attached: false }],
    ['dormant', { dormant: true }],
    ['frozen', { frozen: true }]
  ] as const)('sends nothing %s', async (_name, options) => {
    const { sends, calls } = rig(options)
    await sends.rotate(1)
    expect(calls).toEqual([])
    expect(sends.rotationsInPlace).toBe(0)
  })

  it('is bounded and reports a timeout as the apply operation', async () => {
    vi.useFakeTimers()
    try {
      const { sends, timedOut } = rig({ hang: true })
      const sent = sends.rotate(5)
      await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS)
      await sent
      expect(timedOut).toHaveBeenCalledWith('apply', 5, true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("an apply resend after a rotation sends every value (sendAll), a superset of the rotation's", async () => {
    const { sends, calls } = rig()
    await sends.rotate(1)
    calls.length = 0
    sends.resend('apply', 2)
    await sends.settled
    expect(calls).toEqual(['reset', 'metrics phoneLandscape 0.4', 'identity phone', 'touch true', 'safeArea'])
  })
})

describe('DeviceModeSends.identity – before a preset reload (025-FR-012)', () => {
  function rig(options: { attached?: boolean; hung?: boolean; answer?: 'resolve' | 'reject' | 'hang' } = {}) {
    const calls: string[] = []
    const port = {
      attached: options.attached ?? true,
      probe: { isRunning: true, isHung: options.hung ?? false },
      setIdentity: (id: string) => {
        calls.push(`identity ${id}`)
        if (options.answer === 'hang') return new Promise<void>(() => undefined)
        return options.answer === 'reject' ? Promise.reject(new Error('Target closed')) : Promise.resolve()
      }
    } as unknown as DeviceEmulationPort
    const timedOut = vi.fn<DeviceSendsHost['timedOut']>()
    const s = new DeviceModeSends({
      clock: createManualClock(0),
      port: () => port,
      state: () => INITIAL_DEVICE_MODE_STATE,
      profile: () => null,
      isDevice: () => false,
      dormant: () => false,
      touchSuspended: () => false,
      hasDocument: () => true,
      timedOut,
      answered: vi.fn(),
      isDisposed: () => false
    })
    return { s, calls, timedOut }
  }

  it('sends the identity and settles once it answered', async () => {
    const { s, calls } = rig()
    const sent = s.identity('tablet')
    expect(calls).toEqual(['identity tablet'])
    expect(sent).not.toBeNull()
    await expect(sent).resolves.toBeUndefined()
  })

  it('without an attached port sends nothing and gives nothing to wait for', () => {
    const { s, calls } = rig({ attached: false })
    expect(s.identity('phone')).toBeNull()
    expect(calls).toEqual([])
  })

  it('on a hung page sends it all the same, but gives nothing to wait for', () => {
    const { s, calls } = rig({ hung: true })
    expect(s.identity('desktop')).toBeNull()
    expect(calls).toEqual(['identity desktop'])
  })

  it('never rejects: a refused send settles, and one that never answers settles at the time limit without counting a timeout', async () => {
    await expect(rig({ answer: 'reject' }).s.identity('phone')).resolves.toBeUndefined()
    vi.useFakeTimers()
    try {
      const { s, timedOut } = rig({ answer: 'hang' })
      const settled = vi.fn()
      void s.identity('phone')!.then(settled)
      await vi.advanceTimersByTimeAsync(DEVICE_COMMAND_TIMEOUT_MS - 1)
      expect(settled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toHaveBeenCalledTimes(1)
      expect(timedOut).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
