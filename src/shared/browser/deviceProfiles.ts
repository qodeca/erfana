// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The devices Phone and Tablet stand for (#499, 025-FR-012): Chrome DevTools'
 * own "iPhone 12 Pro" and "iPad Mini" entries, copied from the devtools-frontend
 * revision Chromium 152 pins (`EmulatedDevices.ts`, devtools-frontend
 * 04db1f5240b636511ec4e9058a78f8274a7f65ee), each in portrait and landscape
 * (the #499 addition of 2026-11-27): a landscape profile is its portrait
 * profile turned – Chrome's "horizontal" mode of the same device – and
 * presents the same identity.
 *
 * Deep-frozen. A changed value is a reviewed edit here, re-checked against the
 * parity golden (`e2e/fixtures/browser/device-parity.golden.json`,
 * `npm run record:device-parity`). Nothing else may build a device: the CDP
 * allow-list pins the emulation commands to exactly these values.
 */

export type DeviceProfileId = 'phone' | 'phoneLandscape' | 'tablet' | 'tabletLandscape'

/** The identity a profile presents: one per device, whatever its orientation (025-NFR-001). */
export type DeviceIdentityId = 'phone' | 'tablet'

export type DeviceOrientation = 'portrait' | 'landscape'

/** CDP `Emulation.ScreenOrientation` as DevTools sends it: vertical mode at 0°, horizontal at 90°. */
export type DeviceScreenOrientation =
  | { readonly type: 'portraitPrimary'; readonly angle: 0 }
  | { readonly type: 'landscapePrimary'; readonly angle: 90 }

/**
 * CDP `Emulation.UserAgentMetadata` as DevTools sends it for these devices:
 * no brands, so Chromium fills in its own default brand list.
 */
export interface DeviceUserAgentMetadata {
  readonly platform: string
  readonly platformVersion: string
  readonly architecture: string
  readonly model: string
  readonly mobile: boolean
}

export interface DeviceProfile {
  readonly id: DeviceProfileId
  /** The identity it presents: its portrait profile's id. */
  readonly identity: DeviceIdentityId
  readonly orientation: DeviceOrientation
  /** The device's name in Chrome DevTools' device list (each device is listed once, in both orientations). */
  readonly deviceName: 'iPhone 12 Pro' | 'iPad Mini'
  /** Size in CSS pixels in the profile's orientation; the screen has the same size. */
  readonly width: number
  readonly height: number
  readonly deviceScaleFactor: number
  readonly userAgent: string
  readonly userAgentMetadata: DeviceUserAgentMetadata
  /** What `navigator.maxTouchPoints` reports (DevTools' touch emulation). */
  readonly maxTouchPoints: number
  readonly screenOrientation: DeviceScreenOrientation
}

const IOS_VERSION = '18.5'
const PORTRAIT = { type: 'portraitPrimary', angle: 0 } as const
const LANDSCAPE = { type: 'landscapePrimary', angle: 90 } as const

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner)
    Object.freeze(value)
  }
  return value
}

const PHONE: DeviceProfile = {
  id: 'phone',
  identity: 'phone',
  orientation: 'portrait',
  deviceName: 'iPhone 12 Pro',
  width: 390,
  height: 844,
  deviceScaleFactor: 3,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  userAgentMetadata: { platform: 'iOS', platformVersion: IOS_VERSION, architecture: '', model: 'iPhone', mobile: true },
  maxTouchPoints: 1,
  screenOrientation: { ...PORTRAIT }
}

const TABLET: DeviceProfile = {
  id: 'tablet',
  identity: 'tablet',
  orientation: 'portrait',
  deviceName: 'iPad Mini',
  width: 768,
  height: 1024,
  deviceScaleFactor: 2,
  userAgent:
    'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  userAgentMetadata: { platform: 'iOS', platformVersion: IOS_VERSION, architecture: '', model: 'iPad', mobile: true },
  maxTouchPoints: 1,
  screenOrientation: { ...PORTRAIT }
}

/**
 * `portrait` turned sideways, as Chrome's rotate does: width and height (and so the screen) swapped, the
 * landscape orientation, everything else copied – so the user agent, metadata and touch cannot drift.
 */
function turned(portrait: DeviceProfile, id: DeviceProfileId): DeviceProfile {
  return {
    ...portrait,
    id,
    orientation: 'landscape',
    width: portrait.height,
    height: portrait.width,
    userAgentMetadata: { ...portrait.userAgentMetadata },
    screenOrientation: { ...LANDSCAPE }
  }
}

/** Every device profile, by preset. */
export const DEVICE_PROFILES: Readonly<Record<DeviceProfileId, DeviceProfile>> = deepFreeze({
  phone: PHONE,
  phoneLandscape: turned(PHONE, 'phoneLandscape'),
  tablet: TABLET,
  tabletLandscape: turned(TABLET, 'tabletLandscape')
})

export function deviceProfile(id: DeviceProfileId): DeviceProfile {
  const profile = DEVICE_PROFILES[id]
  if (profile === undefined) throw new Error(`unknown device profile: ${String(id)}`)
  return profile
}

/**
 * The same device in the other orientation – Chrome's rotate – derived from the table, not stored.
 *
 * @throws Error unless exactly one profile in `profiles` has the same identity and the other orientation
 */
export function rotationPartner(id: DeviceProfileId, profiles: Readonly<Record<string, DeviceProfile>> = DEVICE_PROFILES): DeviceProfileId {
  const profile = profiles[id]
  if (profile === undefined) throw new Error(`unknown device profile: ${String(id)}`)
  const partners = Object.values(profiles).filter((p) => p.identity === profile.identity && p.orientation !== profile.orientation)
  if (partners.length !== 1) throw new Error(`device profile ${id} has ${partners.length} rotation partners`)
  return partners[0]!.id
}
