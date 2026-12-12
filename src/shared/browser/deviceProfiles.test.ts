// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { DEVICE_PROFILES, deviceProfile, rotationPartner, type DeviceProfile, type DeviceProfileId } from './deviceProfiles'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface GoldenProbe {
  readonly userAgent: string
  readonly platform: string
  readonly userAgentData: { readonly mobile: boolean; readonly platform: string } | null
  readonly screenWidth: number
  readonly screenHeight: number
  readonly innerWidth: number
  readonly devicePixelRatio: number
  readonly maxTouchPoints: number
  readonly orientation: string
  readonly orientationAngle: number
  readonly windowOrientation: number | null
}

interface GoldenDevice {
  readonly deviceName: string
  readonly probe: { readonly first: GoldenProbe; readonly load: GoldenProbe }
  readonly headers: Readonly<Record<string, Readonly<Record<string, string>>>>
}

interface Golden {
  readonly provenance: Readonly<Record<string, unknown>> & { readonly electron: string; readonly chromium: string }
  readonly devices: Readonly<Record<DeviceProfileId, GoldenDevice>>
}

const readJson = (relative: string): unknown => JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8'))

describe('device profiles (#499)', () => {
  it("are Chrome DevTools' iPhone 12 Pro, portrait, as devtools-frontend 04db1f52 lists it", () => {
    expect(DEVICE_PROFILES.phone).toEqual({
      id: 'phone',
      identity: 'phone',
      orientation: 'portrait',
      deviceName: 'iPhone 12 Pro',
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
      userAgentMetadata: { platform: 'iOS', platformVersion: '18.5', architecture: '', model: 'iPhone', mobile: true },
      maxTouchPoints: 1,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    })
  })

  it("and Chrome DevTools' iPad Mini, portrait", () => {
    expect(DEVICE_PROFILES.tablet).toEqual({
      id: 'tablet',
      identity: 'tablet',
      orientation: 'portrait',
      deviceName: 'iPad Mini',
      width: 768,
      height: 1024,
      deviceScaleFactor: 2,
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
      userAgentMetadata: { platform: 'iOS', platformVersion: '18.5', architecture: '', model: 'iPad', mobile: true },
      maxTouchPoints: 1,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    })
  })

  it.each([
    ['phoneLandscape', 'phone', 844, 390, 3],
    ['tabletLandscape', 'tablet', 1024, 768, 2]
  ] as const)("%s is Chrome DevTools' horizontal mode of the %s device: turned, same identity", (id, portraitId, width, height, dpr) => {
    const portrait = DEVICE_PROFILES[portraitId]
    expect(DEVICE_PROFILES[id]).toEqual({
      ...portrait,
      id,
      orientation: 'landscape',
      width,
      height,
      deviceScaleFactor: dpr,
      screenOrientation: { type: 'landscapePrimary', angle: 90 }
    })
    // Nothing of the identity may drift from the portrait profile's.
    const landscape = DEVICE_PROFILES[id]
    expect([landscape.identity, landscape.deviceName, landscape.userAgent, landscape.maxTouchPoints]).toEqual([
      portrait.identity,
      portrait.deviceName,
      portrait.userAgent,
      portrait.maxTouchPoints
    ])
    expect(landscape.userAgentMetadata).toEqual(portrait.userAgentMetadata)
  })

  it('has exactly two devices, each portrait and landscape', () => {
    expect(Object.keys(DEVICE_PROFILES)).toEqual(['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
    for (const [id, profile] of Object.entries(DEVICE_PROFILES)) expect(profile.id).toBe(id)
    expect(new Set(Object.values(DEVICE_PROFILES).map((p) => p.identity))).toEqual(new Set(['phone', 'tablet']))
  })

  it('are frozen to the leaves, the turned profiles included', () => {
    const leavesFrozen = (value: unknown): boolean =>
      typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(leavesFrozen))
    expect(Object.isFrozen(DEVICE_PROFILES)).toBe(true)
    for (const profile of Object.values(DEVICE_PROFILES)) {
      expect(leavesFrozen(profile), profile.id).toBe(true)
      expect(Object.isFrozen(profile.userAgentMetadata)).toBe(true)
      expect(Object.isFrozen(profile.screenOrientation)).toBe(true)
    }
    // Copied, not shared: freezing one profile's parts never reaches into another's.
    expect(DEVICE_PROFILES.phoneLandscape.userAgentMetadata).not.toBe(DEVICE_PROFILES.phone.userAgentMetadata)
  })

  it('derives the rotation partner: the same identity in the other orientation, both ways', () => {
    expect(rotationPartner('phone')).toBe('phoneLandscape')
    expect(rotationPartner('phoneLandscape')).toBe('phone')
    expect(rotationPartner('tablet')).toBe('tabletLandscape')
    expect(rotationPartner('tabletLandscape')).toBe('tablet')
    for (const id of Object.keys(DEVICE_PROFILES) as DeviceProfileId[]) expect(rotationPartner(rotationPartner(id))).toBe(id)
  })

  it('refuses a table where a profile has no rotation partner, or more than one', () => {
    const noPartner = Object.fromEntries(Object.entries(DEVICE_PROFILES).filter(([id]) => id !== 'phoneLandscape'))
    expect(() => rotationPartner('phone', noPartner)).toThrow(/0 rotation partners/)
    const twin: DeviceProfile = { ...DEVICE_PROFILES.phoneLandscape, id: 'tabletLandscape' }
    expect(() => rotationPartner('phone', { ...DEVICE_PROFILES, extra: twin })).toThrow(/2 rotation partners/)
    expect(() => rotationPartner('watch' as DeviceProfileId)).toThrow(/unknown device profile/)
  })

  it('looks a profile up by id and refuses any other id', () => {
    expect(deviceProfile('tablet')).toBe(DEVICE_PROFILES.tablet)
    expect(() => deviceProfile('watch' as DeviceProfileId)).toThrow(/unknown device profile/)
  })
})

describe('device parity golden (#499 plan § 6, recorded by npm run record:device-parity)', () => {
  const golden = readJson('e2e/fixtures/browser/device-parity.golden.json') as Golden

  it('golden provenance matches the pinned profile', () => {
    // Recorded in this repository's Electron: after an Electron bump, record it again.
    expect(golden.provenance.electron).toBe((readJson('node_modules/electron/package.json') as { version: string }).version)
    expect(Object.keys(golden.provenance).sort()).toEqual(['arch', 'chromium', 'displayScale', 'electron', 'os', 'source'])
    expect(Object.keys(golden.devices).sort()).toEqual(['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
    for (const id of ['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const) {
      const profile = DEVICE_PROFILES[id]
      const device = golden.devices[id]
      expect(device.deviceName).toBe(profile.deviceName)
      for (const probe of [device.probe.first, device.probe.load]) {
        expect(probe).toMatchObject({
          userAgent: profile.userAgent,
          platform: '$host',
          screenWidth: profile.width,
          screenHeight: profile.height,
          innerWidth: profile.width,
          devicePixelRatio: profile.deviceScaleFactor,
          maxTouchPoints: profile.maxTouchPoints,
          orientation: profile.orientation === 'landscape' ? 'landscape-primary' : 'portrait-primary',
          orientationAngle: profile.screenOrientation.angle,
          windowOrientation: profile.screenOrientation.angle
        })
        expect(probe.userAgentData).toMatchObject({ mobile: profile.userAgentMetadata.mobile, platform: profile.userAgentMetadata.platform })
      }
      for (const [kind, headers] of Object.entries(device.headers)) {
        expect(headers['user-agent'], kind).toBe(profile.userAgent)
      }
    }
  })

  it('holds no host name, user or path', () => {
    const text = JSON.stringify(golden)
    expect(text).not.toMatch(/\/Users\/|\/home\/|[A-Z]:\\\\|localhost|127\.0\.0\.1/)
  })

  // The real Chrome 152 record is taken by hand (e2e/fixtures/browser/README.md § Device parity golden)
  // and committed as device-parity.chrome.json; this case lands with that file.
  it.todo('Chrome record differs only in listed keys (pending the manual Chrome 152 record)')
})
