// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEVTOOLS_DEVICE_NAMES,
  DEVTOOLS_ORIENTATIONS,
  DEVTOOLS_READY_TIMEOUT_MS,
  devToolsDeviceScript,
  isDevToolsDeviceName,
  isDevToolsOrientation,
  setDevToolsDevice,
  type DevToolsHost
} from './devToolsDriver'

function host(answers: unknown[], open = true) {
  const executeJavaScript = vi.fn(async (_code: string) => (answers.length > 1 ? answers.shift() : answers[0]))
  const h: DevToolsHost = { isDevToolsOpened: () => open, devToolsWebContents: { isDestroyed: () => false, executeJavaScript } }
  return { h, executeJavaScript }
}

describe('DevTools driver (#499 M5)', () => {
  // An e2e build: the driver exists only there.
  beforeEach(() => {
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('SEC-4 refuses to build or run the script outside an e2e build', async () => {
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    const { h, executeJavaScript } = host([{ type: 'Device', device: 'iPad Mini', orientation: 'vertical' }])
    expect(() => devToolsDeviceScript('iPad Mini')).toThrow('e2e builds only')
    await expect(setDevToolsDevice(h, 'iPad Mini')).rejects.toThrow('e2e builds only')
    expect(executeJavaScript).not.toHaveBeenCalled()
  })

  it('knows exactly the listed devices and off', () => {
    expect(DEVTOOLS_DEVICE_NAMES).toEqual(['iPhone 12 Pro', 'iPad Mini', 'Pixel 7'])
    expect(isDevToolsDeviceName(null)).toBe(true)
    expect(isDevToolsDeviceName('iPad Mini')).toBe(true)
    expect(isDevToolsDeviceName('ipad mini')).toBe(false)
    expect(isDevToolsDeviceName(7)).toBe(false)
  })

  it('puts the name into the script as JSON only, and refuses any other name', () => {
    expect(devToolsDeviceScript('iPhone 12 Pro')).toContain('const name = "iPhone 12 Pro"')
    expect(devToolsDeviceScript(null)).toContain('const name = null')
    expect(() => devToolsDeviceScript('x"; evil(); "' as never)).toThrow('not a listed device')
  })

  it('#499 addition takes the orientation inside: listed values only, into the script as JSON, its mode found by orientation', () => {
    expect(DEVTOOLS_ORIENTATIONS).toEqual(['vertical', 'horizontal'])
    expect(isDevToolsOrientation('horizontal')).toBe(true)
    expect(isDevToolsOrientation('Horizontal')).toBe(false)
    const script = devToolsDeviceScript('iPhone 12 Pro', 'horizontal')
    expect(script).toContain('const orientation = "horizontal"')
    expect(devToolsDeviceScript('iPhone 12 Pro')).toContain('const orientation = "vertical"')
    expect(script).toContain('device.modes.find((m) => m.orientation === orientation)')
    expect(script).not.toContain('modes[0]')
    // A device without a mode of that orientation reports missing, as an unknown device does.
    expect(script).toMatch(/if \(mode === undefined\) return \{ type: 'missing'/)
    for (const bad of ['sideways', 'vertical"); evil(); ("', 90, null]) {
      expect(() => devToolsDeviceScript('iPad Mini', bad as never), String(bad)).toThrow('not a listed orientation')
    }
  })

  it('#499 addition fails when this DevTools has no mode of that orientation', async () => {
    await expect(setDevToolsDevice(host([{ type: 'missing', device: null, orientation: null }]).h, 'Pixel 7', 'horizontal')).rejects.toThrow('no such device')
  })

  it('retries while the front end loads, then answers what DevTools reports', async () => {
    vi.useFakeTimers()
    const { h, executeJavaScript } = host([undefined, undefined, { type: 'Device', device: 'iPad Mini', orientation: 'horizontal' }])
    executeJavaScript.mockImplementationOnce(async () => {
      throw new Error('not yet')
    })
    const done = setDevToolsDevice(h, 'iPad Mini', 'horizontal')
    await vi.advanceTimersByTimeAsync(500)
    expect(await done).toEqual({ type: 'Device', device: 'iPad Mini', orientation: 'horizontal' })
    // One refusal, two empty answers, then the state.
    expect(executeJavaScript).toHaveBeenCalledTimes(4)
  })

  it('fails when DevTools is closed, the device is unknown, or the front end never answers', async () => {
    await expect(setDevToolsDevice(host([{}], false).h, null)).rejects.toThrow('DevTools is not open')
    await expect(setDevToolsDevice(host([{ type: 'missing', device: null, orientation: null }]).h, 'Pixel 7')).rejects.toThrow('no such device')
    vi.useFakeTimers()
    let t = 0
    const never = setDevToolsDevice(host([null]).h, null, 'vertical', () => t)
    const settled = never.catch((e: unknown) => e)
    t = DEVTOOLS_READY_TIMEOUT_MS
    await vi.advanceTimersByTimeAsync(200)
    expect(String(await settled)).toContain('did not answer')
  })
})
