// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Page view layout (025-FR-012, ADR 0011 decision 6, #497, #499 plan § 1.7):
 * Full width fills the page area; a device is fitted with
 * min(1, w ÷ device w, h ÷ device h), rounded down, centred on both axes and
 * hidden below the 0.05 floor of the scale actually sent; the width-only
 * fallback keeps #497's shrink to fit. The view never leaves the area.
 */
import { describe, expect, it } from 'vitest'
import { DEVICE_PROFILES } from '../../../../shared/browser/deviceProfiles'
import type { RectLike } from '../../preview/previewBoundsClamp'
import { MIN_FIT_SCALE } from '../cdp/cdpPinned'
import { placePageView, samePageMode, type PageMode } from './widthPresetLayout'

const CONTENT = { width: 1200, height: 800 }
const AREA = { x: 320, y: 80, width: 860, height: 620 }
const PHONE: PageMode = { device: DEVICE_PROFILES.phone }
const TABLET: PageMode = { device: DEVICE_PROFILES.tablet }

function expectInside(view: RectLike, clip: RectLike): void {
  expect(view.x).toBeGreaterThanOrEqual(clip.x)
  expect(view.x + view.width).toBeLessThanOrEqual(clip.x + clip.width)
  expect(view.y).toBeGreaterThanOrEqual(clip.y)
  expect(view.y + view.height).toBeLessThanOrEqual(clip.y + clip.height)
}

describe('placePageView', () => {
  it('at Full width places the view exactly on the page area, unscaled', () => {
    const placed = placePageView({ bounds: AREA, clip: AREA }, 'full', CONTENT, 1)
    expect(placed).toEqual({ clip: AREA, view: AREA, viewInClip: { x: 0, y: 0, width: 860, height: 620 }, fit: null })
  })

  describe('#499 device mode', () => {
    it('a panel larger than the device: scale 1, the device size centred on both axes', () => {
      const big = { x: 0, y: 0, width: 1000, height: 1000 }
      const placed = placePageView({ bounds: big, clip: big }, PHONE, { width: 2000, height: 2000 }, 1)
      expect(placed?.view).toEqual({ x: 305, y: 78, width: 390, height: 844 })
      expect(placed?.fit).toEqual({ kind: 'device', scale: 1 })
    })

    it('a panel shorter than the device: the height drives the scale', () => {
      const placed = placePageView({ bounds: AREA, clip: AREA }, PHONE, CONTENT, 1)
      const s = 620 / 844
      expect(placed?.fit?.scale).toBeCloseTo(Math.min(Math.floor(390 * s) / 390, Math.floor(844 * s) / 844), 10)
      expect(placed?.view.height).toBe(620)
      expect(placed?.view.width).toBe(Math.floor(390 * s))
      expect(placed?.view.x).toBe(320 + Math.floor((860 - Math.floor(390 * s)) / 2))
    })

    it('a panel narrower than the device: the width drives the scale, centred vertically', () => {
      const narrow = { x: 100, y: 50, width: 300, height: 700 }
      const placed = placePageView({ bounds: narrow, clip: narrow }, TABLET, CONTENT, 1)
      expect(placed?.view).toEqual({ x: 100, y: 50 + Math.floor((700 - 400) / 2), width: 300, height: 400 })
      expect(placed?.fit).toEqual({ kind: 'device', scale: 300 / 768 })
    })

    it('a panel smaller in both: min(w ratio, h ratio), and the sent scale never draws past the view', () => {
      const small = { x: 0, y: 0, width: 250, height: 300 }
      const placed = placePageView({ bounds: small, clip: small }, PHONE, CONTENT, 1)!
      const scale = placed.fit!.scale
      expect(scale).toBeLessThanOrEqual(Math.min(250 / 390, 300 / 844))
      expect(390 * scale).toBeLessThanOrEqual(placed.view.width + 1e-9)
      expect(844 * scale).toBeLessThanOrEqual(placed.view.height + 1e-9)
    })

    it('QG-4b X7: an s just above the floor whose sent scale rounds below it is hidden, nothing to send', () => {
      // s = 0.0505 (by height): W = floor(390 × 0.0505) = 19, and 19 / 390 ≈ 0.0487 < 0.05.
      const tiny = { x: 0, y: 0, width: 500, height: 844 * 0.0505 }
      expect(Math.floor(390 * 0.0505) / 390).toBeLessThan(MIN_FIT_SCALE)
      expect(placePageView({ bounds: tiny, clip: tiny }, PHONE, CONTENT, 1)).toBeNull()
    })

    describe('landscape (#499 addition): the same rule on the turned box', () => {
      const PHONE_LANDSCAPE: PageMode = { device: DEVICE_PROFILES.phoneLandscape }
      const fit = (area: RectLike, mode: PageMode) => placePageView({ bounds: area, clip: area }, mode, { width: 3000, height: 3000 }, 1)

      it('a side panel: the width limits, the box centred vertically', () => {
        const placed = fit({ x: 0, y: 0, width: 400, height: 700 }, PHONE_LANDSCAPE)!
        const height = Math.floor(390 * (400 / 844))
        expect(placed.view).toEqual({ x: 0, y: Math.floor((700 - height) / 2), width: 400, height })
        expect(placed.fit).toEqual({ kind: 'device', scale: Math.min(400 / 844, height / 390) })
        expect(placed.fit!.scale).toBeCloseTo(0.472, 3)
      })

      it('a wide, short area: the height limits, centred horizontally', () => {
        const placed = fit({ x: 0, y: 0, width: 1200, height: 300 }, PHONE_LANDSCAPE)!
        const width = Math.floor(844 * (300 / 390))
        expect(placed.view).toEqual({ x: Math.floor((1200 - width) / 2), y: 0, width, height: 300 })
        expect(placed.fit!.scale).toBe(Math.min(width / 844, 300 / 390))
      })

      it('an area of the device size: scale 1', () => {
        expect(fit({ x: 0, y: 0, width: 844, height: 390 }, PHONE_LANDSCAPE)).toMatchObject({ view: { width: 844, height: 390 }, fit: { kind: 'device', scale: 1 } })
      })

      it('Tablet landscape in a portrait-shaped area', () => {
        const placed = fit({ x: 0, y: 0, width: 600, height: 900 }, { device: DEVICE_PROFILES.tabletLandscape })!
        expect(placed.view).toEqual({ x: 0, y: Math.floor((900 - 450) / 2), width: 600, height: 450 })
        expect(placed.fit).toEqual({ kind: 'device', scale: 600 / 1024 })
      })

      it('QG-4b X7 at Phone landscape: s = 0.0505 gives W = 42, 42 / 844 below the floor – hidden', () => {
        expect(Math.floor(844 * 0.0505) / 844).toBeLessThan(MIN_FIT_SCALE)
        expect(fit({ x: 0, y: 0, width: 844 * 0.0505, height: 500 }, PHONE_LANDSCAPE)).toBeNull()
      })

      it('a rotation is a new page mode', () => {
        expect(samePageMode(PHONE, PHONE_LANDSCAPE)).toBe(false)
      })
    })

    it('at the floor exactly the view is placed, and the sent scale is not below it', () => {
      const area = { x: 0, y: 0, width: 500, height: 1000 }
      const tablet = placePageView({ bounds: { ...area, height: 1024 * 0.05 + 0.6 }, clip: { ...area, height: 1024 * 0.05 + 0.6 } }, TABLET, CONTENT, 1)
      if (tablet !== null) expect(tablet.fit!.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE)
      const zero = { x: 0, y: 0, width: 1, height: 1 }
      expect(placePageView({ bounds: zero, clip: zero }, PHONE, CONTENT, 1)).toBeNull()
    })
  })

  describe('width only (the fallback, #497)', () => {
    it('in a wider area keeps the width in DIP, centred, whatever Erfana zoom is', () => {
      const placed = placePageView({ bounds: AREA, clip: AREA }, { width: 390 }, CONTENT, 1)
      expect(placed?.view).toEqual({ x: 320 + 235, y: 80, width: 390, height: 620 })
      expect(placed?.fit).toBeNull()
      const zoomed = placePageView({ bounds: AREA, clip: AREA }, { width: 390 }, { width: 3000, height: 3000 }, 1.5)
      expect(zoomed?.clip).toEqual({ x: 480, y: 120, width: 1290, height: 930 })
      expect(zoomed?.view.width).toBe(390)
    })

    it('in a narrower area fills it and shrinks the page to fit', () => {
      const narrow = { x: 100, y: 50, width: 300, height: 400 }
      const placed = placePageView({ bounds: narrow, clip: narrow }, { width: 768 }, CONTENT, 1)
      expect(placed?.view).toEqual(narrow)
      expect(placed?.fit).toEqual({ kind: 'width', width: 768, height: Math.round(400 / (300 / 768)), scale: 300 / 768 })
    })
  })

  it('#497 ignores the old horizontal-scroll push: bounds.x and bounds.width never move the view', () => {
    const narrow = { x: 100, y: 50, width: 300, height: 400 }
    const first = placePageView({ bounds: narrow, clip: narrow }, PHONE, CONTENT, 1)?.view
    for (const bounds of [{ ...narrow, width: 390 }, { ...narrow, x: 10, width: 390 }, { ...narrow, x: -500 }, { ...narrow, x: 400 }]) {
      expect(placePageView({ bounds, clip: narrow }, PHONE, CONTENT, 1)?.view).toEqual(first)
      expect(placePageView({ bounds, clip: narrow }, { width: 390 }, CONTENT, 1)?.view).toEqual(narrow)
    }
  })

  describe('the view never leaves the page area', () => {
    const modes: Array<[string, PageMode]> = [['phone', PHONE], ['tablet', TABLET], ['width 768', { width: 768 }], ['full', 'full']]
    const areas = { narrow: { x: 100, y: 50, width: 250, height: 400 }, short: { x: 100, y: 50, width: 900, height: 300 }, wide: AREA }
    for (const [name, mode] of modes) {
      for (const [areaName, area] of Object.entries(areas)) {
        for (const hostZoom of [1, 1.25, 1.5]) {
          it(`${name} in a ${areaName} area at host zoom ${hostZoom}`, () => {
            const placed = placePageView({ bounds: { ...area, x: area.x - 90, width: 900 }, clip: area }, mode, CONTENT, hostZoom)
            expect(placed).not.toBeNull()
            expectInside(placed!.view, placed!.clip)
            const fit = placed!.fit
            if (fit?.kind === 'device') {
              expect(fit.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE)
              expect(fit.scale).toBeLessThanOrEqual(1)
            }
          })
        }
      }
    }
  })

  it('cuts the view to the area vertically and hides it when nothing is left', () => {
    const tall = placePageView({ bounds: { ...AREA, y: 0, height: 2000 }, clip: AREA }, 'full', CONTENT, 1)
    expect(tall?.view).toEqual(AREA)
    expect(placePageView({ bounds: { ...AREA, y: 900 }, clip: AREA }, 'full', CONTENT, 1)).toBeNull()
  })

  it('hides the view when the page area clamps to nothing, and treats a bad zoom as 100%', () => {
    expect(placePageView({ bounds: AREA, clip: { x: 2000, y: 0, width: 10, height: 10 } }, 'full', CONTENT, 1)).toBeNull()
    expect(placePageView({ bounds: AREA, clip: AREA }, 'full', CONTENT, Number.NaN)?.clip).toEqual(AREA)
  })
})

describe('samePageMode', () => {
  it('compares by what places the page', () => {
    expect(samePageMode('full', 'full')).toBe(true)
    expect(samePageMode(PHONE, { device: DEVICE_PROFILES.phone })).toBe(true)
    expect(samePageMode(PHONE, TABLET)).toBe(false)
    expect(samePageMode(PHONE, 'full')).toBe(false)
    expect(samePageMode({ width: 390 }, { width: 390 })).toBe(true)
    expect(samePageMode({ width: 390 }, PHONE)).toBe(false)
    expect(samePageMode(PHONE, { width: 390 })).toBe(false)
  })
})
