// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import {
  WIDTH_PRESETS,
  WIDTH_PRESET_IDS,
  deviceRecord,
  isRotation,
  matchedPreset,
  presetChange,
  presetOfDevice,
  isDeviceModeOverride,
  isDeviceOverride,
  presetOverflowsPanel,
  presetViewWidth,
  widthPreset,
  widthPresetRecord,
  type WidthPresetId
} from './widthPresets'
import { DEVICE_PROFILES, type DeviceProfileId } from './deviceProfiles'

describe('width presets (025-FR-012)', () => {
  it('025-AC-012 has the five labelled presets in menu order, rotation partners together', () => {
    expect(WIDTH_PRESETS.map(p => p.label)).toEqual([
      'Full width',
      'Phone width (390px)',
      'Phone landscape (844px)',
      'Tablet width (768px)',
      'Tablet landscape (1024px)'
    ])
    expect(WIDTH_PRESETS.map(p => p.id)).toEqual([...WIDTH_PRESET_IDS])
    expect(WIDTH_PRESETS.map(p => p.recordName)).toEqual(['Full width', 'Phone width', 'Phone landscape', 'Tablet width', 'Tablet landscape'])
    expect(Object.isFrozen(WIDTH_PRESETS)).toBe(true)
  })

  it('025-AC-012 sets 390, 844, 768 and 1024 CSS px, and the panel width at Full width', () => {
    expect(presetViewWidth('phone', 1200)).toBe(390)
    expect(presetViewWidth('phoneLandscape', 1200)).toBe(844)
    expect(presetViewWidth('tablet', 1200)).toBe(768)
    expect(presetViewWidth('tabletLandscape', 1200)).toBe(1024)
    expect(presetViewWidth('full', 1200)).toBe(1200)
  })

  it('025-AC-012 scrolls horizontally only when the panel is narrower than the preset', () => {
    expect(presetOverflowsPanel('phone', 389)).toBe(true)
    expect(presetOverflowsPanel('phone', 390)).toBe(false)
    expect(presetOverflowsPanel('full', 200)).toBe(false)
  })

  it('025-AC-012 records Full width, not none, at 125% zoom', () => {
    const page = { innerWidth: 960, innerHeight: 600, zoomFactor: 1.25 }
    expect(widthPresetRecord('full', page, 1200)).toEqual({ kind: 'preset', name: 'Full width' })
  })

  it('records none with the page size when DevTools device mode overrides it (025-FR-013)', () => {
    expect(widthPresetRecord('phone', { innerWidth: 412, innerHeight: 915, zoomFactor: 1 }, 1200)).toEqual({
      kind: 'none',
      width: 412,
      height: 915
    })
    expect(isDeviceModeOverride(391, 1, 390)).toBe(false)
    expect(isDeviceModeOverride(391.01, 1, 390)).toBe(true)
  })

  it('#499 Phone and Tablet stand for a device profile of the same width; Full width for none', () => {
    expect(WIDTH_PRESETS.map(p => p.device)).toEqual([null, 'phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
    for (const preset of WIDTH_PRESETS) {
      if (preset.device !== null) expect(DEVICE_PROFILES[preset.device].width).toBe(preset.width)
      expect(Object.isFrozen(preset)).toBe(true)
    }
  })

  it('#499 names the preset of every device profile, and back', () => {
    for (const id of Object.keys(DEVICE_PROFILES) as DeviceProfileId[]) {
      expect(widthPreset(presetOfDevice(id)).device).toBe(id)
    }
  })

  it('#499 a rotation is exactly the same device in its two orientations (all 25 ordered pairs)', () => {
    const rotations = new Set(['phone>phoneLandscape', 'phoneLandscape>phone', 'tablet>tabletLandscape', 'tabletLandscape>tablet'])
    for (const a of WIDTH_PRESET_IDS) {
      for (const b of WIDTH_PRESET_IDS) expect(isRotation(a, b), `${a} > ${b}`).toBe(rotations.has(`${a}>${b}`))
    }
  })

  describe('#499 presetChange: what choosing a preset does', () => {
    const live = { reloading: false, dormant: false }

    it('does nothing for the preset already chosen, whatever the tab is doing', () => {
      expect(presetChange('phone', 'phone', live)).toBe('none')
      expect(presetChange('phone', 'phone', { reloading: true, dormant: true })).toBe('none')
    })

    it('applies to the next page on a dormant tab, ahead of a reload in flight', () => {
      expect(presetChange('full', 'phone', { reloading: false, dormant: true })).toBe('dormant')
      expect(presetChange('phone', 'phoneLandscape', { reloading: true, dormant: true })).toBe('dormant')
    })

    it('joins a preset reload under way, a rotation included', () => {
      expect(presetChange('full', 'tablet', { reloading: true, dormant: false })).toBe('joinReload')
      expect(presetChange('phone', 'phoneLandscape', { reloading: true, dormant: false })).toBe('joinReload')
    })

    it('reloads for every other change, across devices and to or from Full width', () => {
      expect(presetChange('phoneLandscape', 'tablet', live)).toBe('reload')
      expect(presetChange('full', 'phoneLandscape', live)).toBe('reload')
      expect(presetChange('tabletLandscape', 'full', live)).toBe('reload')
    })

    it('turns the same device in place, both ways, for both devices', () => {
      expect(presetChange('phone', 'phoneLandscape', live)).toBe('rotate')
      expect(presetChange('phoneLandscape', 'phone', live)).toBe('rotate')
      expect(presetChange('tablet', 'tabletLandscape', live)).toBe('rotate')
      expect(presetChange('tabletLandscape', 'tablet', live)).toBe('rotate')
      // Across devices the identity changes: a reload.
      expect(presetChange('phone', 'tabletLandscape', live)).toBe('reload')
    })

    it('ranks none > dormant > joinReload > rotate > reload', () => {
      const all = { reloading: true, dormant: true }
      expect(presetChange('phone', 'phone', all)).toBe('none')
      expect(presetChange('phone', 'phoneLandscape', all)).toBe('dormant')
      expect(presetChange('phone', 'phoneLandscape', { reloading: true, dormant: false })).toBe('joinReload')
      expect(presetChange('phone', 'phoneLandscape', live)).toBe('rotate')
      expect(presetChange('phone', 'tablet', live)).toBe('reload')
    })
  })

  it('refuses an unknown preset id', () => {
    expect(() => widthPreset('watch' as WidthPresetId)).toThrow(/unknown width preset/)
  })

  describe('025-FR-013 device check at Phone and Tablet (#499)', () => {
    const phone = DEVICE_PROFILES.phone
    const phoneFacts = { screenWidth: 390, screenHeight: 844, devicePixelRatio: 3, userAgent: phone.userAgent, innerWidth: 980, innerHeight: 2121 }
    const page = { zoomFactor: 1, panelWidth: 600, widthOnly: false }

    it('records the preset when the page shows the preset’s device, whatever its viewport tag makes of innerWidth', () => {
      expect(isDeviceOverride('phone', phoneFacts, 1)).toBe(false)
      expect(deviceRecord('phone', phoneFacts, page)).toEqual({ kind: 'preset', name: 'Phone width' })
    })

    it('records the preset for a DevTools device identical to it, and with the zoom taken out of the pixel ratio', () => {
      expect(deviceRecord('phone', { ...phoneFacts, devicePixelRatio: 3.3 }, { ...page, zoomFactor: 1.1 })).toEqual({ kind: 'preset', name: 'Phone width' })
      // Measured (Electron 44.9.3): under Erfana's device mode the zoom keys leave the emulated ratio as it is (#499 Z1).
      expect(deviceRecord('phone', phoneFacts, { ...page, zoomFactor: 1.1 })).toEqual({ kind: 'preset', name: 'Phone width' })
      const tablet = DEVICE_PROFILES.tablet
      expect(isDeviceOverride('tablet', { ...phoneFacts, screenWidth: 768, screenHeight: 1024, devicePixelRatio: 2, userAgent: tablet.userAgent }, 1.25)).toBe(false)
      // Neither the ratio nor the ratio over the zoom is the device's: an override.
      expect(isDeviceOverride('phone', { ...phoneFacts, devicePixelRatio: 2.625 }, 1.1)).toBe(true)
    })

    it('records none with the page size when the screen, the pixel ratio or the user agent differ', () => {
      const pixel7 = { screenWidth: 412, screenHeight: 915, devicePixelRatio: 2.625, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7)', innerWidth: 412, innerHeight: 915 }
      expect(deviceRecord('phone', pixel7, page)).toEqual({ kind: 'none', width: 412, height: 915 })
      expect(isDeviceOverride('phone', { ...phoneFacts, screenHeight: 845 }, 1)).toBe(true)
      expect(isDeviceOverride('phone', { ...phoneFacts, devicePixelRatio: 2 }, 1)).toBe(true)
      expect(isDeviceOverride('phone', { ...phoneFacts, userAgent: DEVICE_PROFILES.tablet.userAgent }, 1)).toBe(true)
      expect(isDeviceOverride('tablet', phoneFacts, 1)).toBe(true)
      // A zoom the page does not report counts as 1.
      expect(isDeviceOverride('phone', phoneFacts, 0)).toBe(false)
    })

    it('checks a landscape preset against its own, turned screen', () => {
      const landscape = { ...phoneFacts, screenWidth: 844, screenHeight: 390, innerWidth: 980, innerHeight: 453 }
      expect(isDeviceOverride('phoneLandscape', landscape, 1)).toBe(false)
      expect(deviceRecord('phoneLandscape', landscape, page)).toEqual({ kind: 'preset', name: 'Phone landscape' })
      // The portrait screen at a landscape preset is DevTools' doing, and the reverse.
      expect(isDeviceOverride('phoneLandscape', phoneFacts, 1)).toBe(true)
      expect(isDeviceOverride('phone', landscape, 1)).toBe(true)
    })

    it('#499 addition D6: a DevTools rotate of the applied device records the partner; any other device none (§ 6.1 table)', () => {
      const tablet = DEVICE_PROFILES.tablet
      const phoneLandscapeFacts = { ...phoneFacts, screenWidth: 844, screenHeight: 390, innerWidth: 980, innerHeight: 453 }
      const tabletLandscapeFacts = { ...phoneFacts, screenWidth: 1024, screenHeight: 768, devicePixelRatio: 2, userAgent: tablet.userAgent, innerWidth: 1024, innerHeight: 768 }
      const pixel7 = { screenWidth: 412, screenHeight: 915, devicePixelRatio: 2.625, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7)', innerWidth: 412, innerHeight: 915 }
      // Toolbar Phone, DevTools iPhone 12 Pro horizontal: Phone landscape.
      expect(matchedPreset('phone', phoneLandscapeFacts, 1)).toBe('phoneLandscape')
      expect(deviceRecord('phone', phoneLandscapeFacts, page)).toEqual({ kind: 'preset', name: 'Phone landscape' })
      // Toolbar Phone landscape, DevTools iPhone 12 Pro vertical: Phone width; horizontal: as applied.
      expect(deviceRecord('phoneLandscape', phoneFacts, page)).toEqual({ kind: 'preset', name: 'Phone width' })
      expect(matchedPreset('phoneLandscape', phoneLandscapeFacts, 1)).toBe('phoneLandscape')
      // Toolbar Phone landscape, DevTools iPad Mini horizontal: none, with the size the page reports.
      expect(matchedPreset('phoneLandscape', tabletLandscapeFacts, 1)).toBeNull()
      expect(deviceRecord('phoneLandscape', tabletLandscapeFacts, page)).toEqual({ kind: 'none', width: 1024, height: 768 })
      // Toolbar Tablet landscape, DevTools Pixel 7: none; Tablet and its partner both ways.
      expect(deviceRecord('tabletLandscape', pixel7, page)).toEqual({ kind: 'none', width: 412, height: 915 })
      expect(matchedPreset('tablet', tabletLandscapeFacts, 1)).toBe('tabletLandscape')
      expect(matchedPreset('tabletLandscape', { ...tabletLandscapeFacts, screenWidth: 768, screenHeight: 1024 }, 1)).toBe('tablet')
      // Full width stands for no device.
      expect(matchedPreset('full', phoneFacts, 1)).toBeNull()
    })

    it('keeps the width check at Full width and in the width-only fallback, and the preset without facts', () => {
      expect(deviceRecord('full', { ...phoneFacts, innerWidth: 600, innerHeight: 500 }, page)).toEqual({ kind: 'preset', name: 'Full width' })
      expect(deviceRecord('full', { ...phoneFacts, innerWidth: 412, innerHeight: 915 }, page)).toEqual({ kind: 'none', width: 412, height: 915 })
      expect(deviceRecord('phone', { ...phoneFacts, userAgent: 'desktop', innerWidth: 390 }, { ...page, widthOnly: true })).toEqual({ kind: 'preset', name: 'Phone width' })
      expect(deviceRecord('phone', null, page)).toEqual({ kind: 'preset', name: 'Phone width' })
    })
  })
})
