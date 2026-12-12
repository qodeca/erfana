// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one driver of Chrome DevTools' own device mode for the e2e tests
 * (#499 plan § 2, M5; 025-FR-013): it runs a fixed script in a tab's open
 * DevTools front end that calls DevTools' `DeviceModeModel` – the
 * `emulation.toggle-device-mode` action is not registered in a detached
 * DevTools window (probe P4). Test builds only, like every test hook.
 *
 * The device is one of {@link DEVTOOLS_DEVICE_NAMES} and its orientation one of
 * {@link DEVTOOLS_ORIENTATIONS} (DevTools' rotate, #499 addition), both
 * checked here and passed into the script only through `JSON.stringify`, so
 * no caller can put code into the front end. The script picks the device's
 * mode of that orientation and reports `missing` when it has none. The script is the only place that names DevTools'
 * internals; `cdpSendCommandGuard.test.ts` keeps it the only one.
 */

/** The DevTools devices the driver may choose. */
export const DEVTOOLS_DEVICE_NAMES = Object.freeze(['iPhone 12 Pro', 'iPad Mini', 'Pixel 7'] as const)
export type DevToolsDeviceName = (typeof DEVTOOLS_DEVICE_NAMES)[number]

/** DevTools' two device orientations (its rotate button): `EmulatedDevices` mode orientations. */
export const DEVTOOLS_ORIENTATIONS = Object.freeze(['vertical', 'horizontal'] as const)
export type DevToolsOrientation = (typeof DEVTOOLS_ORIENTATIONS)[number]

/** How long the front end may take to load its emulation module before the driver gives up. */
export const DEVTOOLS_READY_TIMEOUT_MS = 10_000
/** The gap between tries while the front end loads. */
const RETRY_MS = 100

/** What DevTools reports after the switch: its device-mode type, the device it emulates and in which orientation. */
export interface DevToolsDeviceState {
  readonly type: string
  readonly device: string | null
  readonly orientation: string | null
}

/** The page side the driver needs: the tab's DevTools front end, once open. */
export interface DevToolsHost {
  isDevToolsOpened(): boolean
  readonly devToolsWebContents: { isDestroyed(): boolean; executeJavaScript(code: string): Promise<unknown> } | null
}

/** Whether `name` is a device the driver may choose (`null`: device mode off). */
export function isDevToolsDeviceName(name: unknown): name is DevToolsDeviceName | null {
  return name === null || (typeof name === 'string' && (DEVTOOLS_DEVICE_NAMES as readonly string[]).includes(name))
}

/** Whether `orientation` is one of {@link DEVTOOLS_ORIENTATIONS}. */
export function isDevToolsOrientation(orientation: unknown): orientation is DevToolsOrientation {
  return typeof orientation === 'string' && (DEVTOOLS_ORIENTATIONS as readonly string[]).includes(orientation)
}

/**
 * The script that turns DevTools' device mode to `name` held in `orientation`, or off.
 *
 * @throws Error outside an e2e build, for a name outside {@link DEVTOOLS_DEVICE_NAMES}, or an orientation outside
 *   {@link DEVTOOLS_ORIENTATIONS}
 */
export function devToolsDeviceScript(name: DevToolsDeviceName | null, orientation: DevToolsOrientation = 'vertical'): string {
  if (!__ERFANA_TEST_HOOKS__) throw new Error('The DevTools driver is available in e2e builds only')
  if (!isDevToolsDeviceName(name)) throw new Error('DevTools driver: not a listed device')
  if (!isDevToolsOrientation(orientation)) throw new Error('DevTools driver: not a listed orientation')
  const wanted = JSON.stringify(name)
  const turned = JSON.stringify(orientation)
  return [
    '(async () => {',
    "  const E = await import('./models/emulation/emulation.js')",
    '  const model = E.DeviceModeModel.DeviceModeModel.instance()',
    `  const name = ${wanted}`,
    `  const orientation = ${turned}`,
    '  if (name === null) {',
    '    model.emulate(E.DeviceModeModel.Type.None, null, null)',
    '    return { type: String(model.type()), device: null, orientation: null }',
    '  }',
    '  const device = E.EmulatedDevices.EmulatedDevicesList.instance().standard().find((d) => d.title === name)',
    "  if (device === undefined) return { type: 'missing', device: null, orientation: null }",
    '  const mode = device.modes.find((m) => m.orientation === orientation)',
    "  if (mode === undefined) return { type: 'missing', device: null, orientation: null }",
    '  model.emulate(E.DeviceModeModel.Type.Device, device, mode, 1)',
    '  return { type: String(model.type()), device: device.title, orientation: mode.orientation }',
    '})()'
  ].join('\n')
}

function parseState(value: unknown): DevToolsDeviceState | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, device, orientation } = value as Record<string, unknown>
  if (typeof type !== 'string' || (device !== null && typeof device !== 'string')) return null
  if (orientation !== null && typeof orientation !== 'string') return null
  return { type, device, orientation }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Turn the open DevTools' device mode to `name` held in `orientation` (or off), retrying while its front end
 * loads, for at most {@link DEVTOOLS_READY_TIMEOUT_MS}.
 *
 * @throws Error outside an e2e build, when DevTools is not open, the name or orientation is not listed, the device
 *   (or its mode of that orientation) is unknown to this DevTools, or the front end never answered
 */
export async function setDevToolsDevice(
  host: DevToolsHost,
  name: DevToolsDeviceName | null,
  orientation: DevToolsOrientation = 'vertical',
  now: () => number = Date.now
): Promise<DevToolsDeviceState> {
  if (!__ERFANA_TEST_HOOKS__) throw new Error('The DevTools driver is available in e2e builds only')
  const script = devToolsDeviceScript(name, orientation)
  const deadline = now() + DEVTOOLS_READY_TIMEOUT_MS
  for (;;) {
    const front = host.isDevToolsOpened() ? host.devToolsWebContents : null
    if (front === null || front.isDestroyed()) throw new Error('DevTools driver: DevTools is not open')
    const state = parseState(await front.executeJavaScript(script).catch(() => null))
    if (state !== null) {
      if (state.type === 'missing') throw new Error('DevTools driver: this DevTools has no such device')
      return state
    }
    if (now() >= deadline) throw new Error('DevTools driver: the front end did not answer')
    await sleep(RETRY_MS)
  }
}
