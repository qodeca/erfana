// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBrowserDeviceTestHook } from './browserDeviceHook'
import type { BrowserRuntime } from '../services/browser/browserAppSetup'
import { currentBrowserUserAgentOverride, presentedIdentity } from '../services/browser/site/browserUserAgent'

function runtimeWith(tabs: Array<{ id: string; pid: number }>, devTools = { open: false, answer: { type: 'Device', device: 'iPhone 12 Pro', orientation: 'vertical' } as unknown }) {
  const executeJavaScript = vi.fn(async (_code: string) => devTools.answer)
  const list = tabs.map(({ id, pid }) => {
    const contents = {
      getOSProcessId: () => pid,
      isDevToolsOpened: () => devTools.open,
      devToolsWebContents: { isDestroyed: () => false, executeJavaScript }
    }
    return {
      id,
      contents,
      devTools: vi.fn(() => {
        devTools.open = !devTools.open
      }),
      deviceMode: { snapshot: () => ({ chosen: 'phone', pid }), injectFault: vi.fn() }
    }
  })
  return Object.assign({ tabs: { list: () => list } } as unknown as BrowserRuntime, { list, executeJavaScript, devTools })
}

describe('device test hook (#499)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('cannot be built outside an e2e build', () => {
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    expect(() => createBrowserDeviceTestHook(() => runtimeWith([]))).toThrow('e2e builds only')
  })

  describe('in an e2e build', () => {
    function hook(tabs: Array<{ id: string; pid: number }> = [{ id: 't1', pid: 4242 }], runtime = runtimeWith(tabs)) {
      vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
      return createBrowserDeviceTestHook(() => runtime)
    }

    it('reads the three identities from the one source', () => {
      const h = hook()
      expect(h.identity('desktop')).toBe(currentBrowserUserAgentOverride())
      expect(h.identity('phone')).toBe(presentedIdentity('phone'))
      expect(h.identity('tablet')).toBe(presentedIdentity('tablet'))
    })

    it("reads a tab's page process id, and names an unknown tab", () => {
      const h = hook([
        { id: 't1', pid: 4242 },
        { id: 't2', pid: 4243 }
      ])
      expect(h.processId('t2')).toBe(4243)
      expect(() => h.processId('nope')).toThrow('No browser tab nope')
    })

    it('reads the device state and plants a fault', () => {
      const h = hook()
      expect(h.deviceState('t1')).toMatchObject({ chosen: 'phone' })
      expect(h.fault('t1', 'timeout')).toBe(true)
      expect(h.fault('t1', 'screenshotTimeout')).toBe(true)
      expect(() => h.fault('t1', 'other' as never)).toThrow('not a device fault')
      expect(() => h.deviceState('nope')).toThrow('No browser tab nope')
    })

    it("opens and closes DevTools through the tab's own path, only when it is not so already", () => {
      const runtime = runtimeWith([{ id: 't1', pid: 1 }])
      const h = hook(undefined, runtime)
      expect(h.devTools('t1', true)).toBe(true)
      expect(h.devTools('t1', true)).toBe(true)
      expect(runtime.list[0].devTools).toHaveBeenCalledTimes(1)
      expect(h.devTools('t1', false)).toBe(true)
      expect(runtime.list[0].devTools).toHaveBeenCalledTimes(2)
    })

    it('drives DevTools device mode with a listed device and orientation only, both passed as JSON', async () => {
      const runtime = runtimeWith([{ id: 't1', pid: 1 }], { open: true, answer: { type: 'Device', device: 'Pixel 7', orientation: 'vertical' } })
      const h = hook(undefined, runtime)
      expect(await h.devToolsDevice('t1', 'Pixel 7')).toEqual({ type: 'Device', device: 'Pixel 7', orientation: 'vertical' })
      expect(runtime.executeJavaScript.mock.calls[0][0]).toContain('const name = "Pixel 7"')
      expect(runtime.executeJavaScript.mock.calls[0][0]).toContain('const orientation = "vertical"')
      await h.devToolsDevice('t1', 'Pixel 7', 'horizontal')
      expect(runtime.executeJavaScript.mock.calls[1][0]).toContain('const orientation = "horizontal"')
      await expect(h.devToolsDevice('t1', 'Galaxy"); alert(1); ("' as never)).rejects.toThrow('not a listed DevTools device')
      await expect(h.devToolsDevice('t1', 'Pixel 7', 'sideways"); alert(1); ("' as never)).rejects.toThrow('not a listed DevTools orientation')
      expect(runtime.executeJavaScript).toHaveBeenCalledTimes(2)
    })

    it('fails plainly while the browser runtime is not installed', () => {
      vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
      const h = createBrowserDeviceTestHook(() => null)
      expect(() => h.processId('t1')).toThrow('runtime is not installed')
    })
  })
})
