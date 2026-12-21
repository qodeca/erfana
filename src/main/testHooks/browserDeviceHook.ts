// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The device-mode test hooks of the built-in browser (#499): reached as
 * `globalThis.__erfanaTestHooks.device` by e2e tests through `app.evaluate`.
 * Test builds only – reached through `./index`, and building the hook throws
 * outside an e2e build (the `trashEntry.replaceTrash` pattern), so a stray
 * static import cannot put it in force in production.
 *
 * The identities, the page process, the device state, the fault seam
 * (#499 plan § 2), and DevTools: open and closed through the tab's own
 * DevTools path, its device mode driven by the one shared driver
 * (`devToolsDriver.ts`).
 *
 * Never touches a `webContents`' debugger (only `cdp/` may).
 */
import type { BrowserRuntime } from '../services/browser/browserAppSetup'
import type { BrowserTab } from '../services/browser/BrowserTab'
import { presentedIdentity, type IdentityId, type PresentedIdentity } from '../services/browser/site/browserUserAgent'
import type { DeviceModeFault, DeviceModeSnapshot } from '../services/browser/page/PageDeviceMode'
import type { PageViewport } from '../services/browser/pick/pageGeometry'
import { isDevToolsDeviceName, isDevToolsOrientation, setDevToolsDevice, type DevToolsDeviceName, type DevToolsDeviceState, type DevToolsOrientation } from './devToolsDriver'

/** A fault the device engine can be made to meet (#499 plan § 2): the device mode's own fault names. */
export type DeviceFault = DeviceModeFault
const DEVICE_FAULTS: readonly DeviceFault[] = ['timeout', 'detach', 'screenshotTimeout']

export { DEVTOOLS_DEVICE_NAMES, DEVTOOLS_ORIENTATIONS, type DevToolsDeviceName, type DevToolsOrientation } from './devToolsDriver'

export interface BrowserDeviceTestHook {
  /** The identity Erfana presents for `id` – what a page, its requests and workers must report. */
  identity(id: IdentityId): PresentedIdentity
  /** The OS process id of the tab's page renderer (two tabs sharing one process, #499 plan § 6). */
  processId(tabId: string): number
  /** The tab's device-mode state (`PageDeviceMode.snapshot`). */
  deviceState(tabId: string): DeviceModeSnapshot
  /**
   * Make the tab's device sends meet `fault`: `timeout` – they never settle; `detach` – the debugger detaches;
   * `screenshotTimeout` – only the device-size screenshot never settles (025-AC-034).
   */
  fault(tabId: string, fault: DeviceFault): true
  /**
   * The device-size screenshot (`PageDeviceMode.deviceScreenshot`) taken now, with the page held out as the capture
   * holds it: its PNG size, or `null` when it gave none (engine plan A5, T5.2 – the `<webview>` re-probe).
   */
  deviceScreenshot(tabId: string): Promise<{ width: number; height: number } | null>
  /** What pick mode reads of the tab's top document now: scroll, pinch pan and scale (`pick/pageGeometry.ts`); null without a pick pipeline. */
  pickViewport(tabId: string): Promise<PageViewport | null>
  /** Open or close the tab's DevTools through the tab's own path (the toolbar's `devTools`); true once it is so. */
  devTools(tabId: string, open: boolean): boolean
  /** Turn the open DevTools' own device mode to `name` (a listed device) held in `orientation` (default vertical), or off (`null`). */
  devToolsDevice(tabId: string, name: DevToolsDeviceName | null, orientation?: DevToolsOrientation): Promise<DevToolsDeviceState>
}

function requireRuntime(getRuntime: () => BrowserRuntime | null): BrowserRuntime {
  const runtime = getRuntime()
  if (runtime === null) throw new Error('The browser runtime is not installed')
  return runtime
}

/**
 * Build the device hook over the runtime `getRuntime` returns at call time.
 *
 * @throws Error outside an e2e build
 */
export function createBrowserDeviceTestHook(getRuntime: () => BrowserRuntime | null): BrowserDeviceTestHook {
  if (!__ERFANA_TEST_HOOKS__) throw new Error('The device test hook is available in e2e builds only')
  const tab = (tabId: string): BrowserTab => {
    const found = requireRuntime(getRuntime)
      .tabs.list()
      .find((t) => t.id === tabId)
    if (found === undefined) throw new Error(`No browser tab ${tabId}`)
    return found
  }
  return {
    identity: (id) => presentedIdentity(id),
    processId: (tabId) => tab(tabId).contents.getOSProcessId(),
    deviceState: (tabId) => tab(tabId).deviceMode.snapshot(),
    fault: (tabId, fault) => {
      if (!DEVICE_FAULTS.includes(fault)) throw new Error('device hook: not a device fault')
      tab(tabId).deviceMode.injectFault(fault)
      return true
    },
    deviceScreenshot: async (tabId) => {
      const found = tab(tabId)
      const release = found.surface.holdOut()
      try {
        const png = await found.deviceMode.deviceScreenshot()
        // The PNG header: width and height are the big-endian words at bytes 16 and 20.
        if (png === null || png.byteLength < 24) return null
        const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
        return { width: view.getUint32(16), height: view.getUint32(20) }
      } finally {
        release()
      }
    },
    pickViewport: async (tabId) => {
      const runtime = requireRuntime(getRuntime)
      const pick = runtime.picks.forTab(tab(tabId))
      if (pick === null) return null
      pick.viewport.invalidate()
      return pick.viewport.get()
    },
    devTools: (tabId, open) => {
      const found = tab(tabId)
      if (found.contents.isDevToolsOpened() !== open) found.devTools()
      return true
    },
    devToolsDevice: async (tabId, name, orientation = 'vertical') => {
      const found = tab(tabId)
      if (!isDevToolsDeviceName(name)) throw new Error('device hook: not a listed DevTools device')
      if (!isDevToolsOrientation(orientation)) throw new Error('device hook: not a listed DevTools orientation')
      return setDevToolsDevice(found.contents, name, orientation)
    }
  }
}
