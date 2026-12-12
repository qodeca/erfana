// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../shared/clock'
import {
  layoutBoxToView,
  layoutToDocument,
  PageViewportCache,
  parsePageViewport,
  UNPINCHED,
  VIEWPORT_CACHE_MS,
  viewDeltaToCss,
  viewPerCss,
  viewToLayout,
  visibleLayoutBox
} from './pageGeometry'

// Probe P7 (Electron 44.9.3): a page without a viewport tag at Phone, fit 0.5, before and after a double-tap zoom.
const ZOOMED_OUT = { scrollX: 0, scrollY: 0, offsetX: 0, offsetY: 0, scale: 0.3979591727256775 }
const DOUBLE_TAPPED = { scrollX: 0, scrollY: 0, offsetX: 515, offsetY: 456, scale: 1 }

describe('pageGeometry (#499 plan § 3)', () => {
  it('parses the layout and visual viewport of Page.getLayoutMetrics; a frame keeps only its scroll', () => {
    const metrics = {
      cssLayoutViewport: { clientWidth: 980, clientHeight: 2121, pageX: 3, pageY: 200 },
      cssVisualViewport: { offsetX: 515, offsetY: 456, pageX: 518, pageY: 656, scale: 1.5, clientWidth: 260 }
    }
    expect(parsePageViewport(metrics, true)).toEqual({ scrollX: 3, scrollY: 200, offsetX: 515, offsetY: 456, scale: 1.5 })
    expect(parsePageViewport(metrics, false)).toEqual({ scrollX: 3, scrollY: 200, offsetX: 0, offsetY: 0, scale: 1 })
  })

  it('falls back to no scroll and no pinch for a missing, odd or non-positive answer', () => {
    expect(parsePageViewport(undefined, true)).toEqual(UNPINCHED)
    expect(parsePageViewport({ cssVisualViewport: { scale: 0, offsetX: 'x' }, cssLayoutViewport: { pageX: Number.NaN } }, true)).toEqual(UNPINCHED)
    expect(parsePageViewport({ cssVisualViewport: { scale: -2 } }, true).scale).toBe(1)
  })

  it('maps a view point to the layout viewport through the fit, zoom and pinch, and back', () => {
    // At 1×, no pinch: the view point is the CSS point.
    expect(viewToLayout({ x: 120, y: 40 }, 1, UNPINCHED)).toEqual({ x: 120, y: 40 })
    // Fit 0.5 on a zoomed-out page: 1 DIP is 1 / (0.5 × 0.398) CSS px.
    const p = viewToLayout({ x: 139.28571045398712, y: 69.64285522699356 }, 0.5, ZOOMED_OUT)
    expect(p.x).toBeCloseTo(700, 6)
    expect(p.y).toBeCloseTo(350, 6)
    // After the double-tap: the pan comes first (the probe's mouse landed at clientX 700 for (92.5, 75)).
    expect(viewToLayout({ x: 92.5, y: 75 }, 0.5, DOUBLE_TAPPED)).toEqual({ x: 700, y: 606 })
    const box = { x: 600, y: 500, width: 200, height: 100 }
    const inView = layoutBoxToView(box, 0.5, DOUBLE_TAPPED)
    expect(inView).toEqual({ x: 42.5, y: 22, width: 100, height: 50 })
    expect(viewToLayout({ x: inView.x, y: inView.y }, 0.5, DOUBLE_TAPPED)).toEqual({ x: 600, y: 500 })
  })

  it('scales a frame-local offset without the pan, and treats a non-positive drawn scale as 1', () => {
    expect(viewDeltaToCss({ x: 50, y: 25 }, 0.5, DOUBLE_TAPPED)).toEqual({ x: 100, y: 50 })
    expect(viewPerCss(0, UNPINCHED)).toBe(1)
    expect(viewPerCss(-1, { ...UNPINCHED, scale: 2 })).toBe(2)
  })

  it('adds the layout scroll for the document point the engine hit-tests', () => {
    expect(layoutToDocument({ x: 700, y: 150 }, { ...UNPINCHED, scrollY: 200 })).toEqual({ x: 700, y: 350 })
  })

  it('gives what the view shows as a layout box: the pan, and the view over the scale', () => {
    const shown = visibleLayoutBox({ width: 195, height: 422 }, 0.5, ZOOMED_OUT)
    expect(shown.x).toBe(0)
    expect(shown.width).toBeCloseTo(980, 3)
    expect(visibleLayoutBox({ width: 195, height: 422 }, 0.5, DOUBLE_TAPPED)).toEqual({ x: 515, y: 456, width: 390, height: 844 })
  })

  describe('PageViewportCache', () => {
    const metrics = (scale: number) => ({ cssLayoutViewport: { pageX: 0, pageY: 10 }, cssVisualViewport: { offsetX: 1, offsetY: 2, scale } })

    it('reads once per frame per session, shares a read in flight, and reads again when older', async () => {
      const clock = createManualClock(0)
      let scale = 2
      const call = vi.fn(async (_m: string, _p: unknown, _s: string) => metrics(scale))
      const cache = new PageViewportCache({ call }, clock)
      const [a, b] = await Promise.all([cache.get(), cache.get()])
      expect(a).toBe(b)
      expect(call).toHaveBeenCalledTimes(1)
      expect(cache.latest().scale).toBe(2)
      scale = 3
      clock.advance(VIEWPORT_CACHE_MS - 1)
      expect((await cache.get()).scale).toBe(2)
      clock.advance(1)
      expect((await cache.get()).scale).toBe(3)
      expect(call).toHaveBeenCalledTimes(2)
      // A frame's session is its own entry, and has no pinch.
      expect(await cache.get('S1')).toEqual({ scrollX: 0, scrollY: 10, offsetX: 0, offsetY: 0, scale: 1 })
      expect(call).toHaveBeenLastCalledWith('Page.getLayoutMetrics', undefined, 'S1')
    })

    it('drops its reads on invalidate (a scroll, a resize), and the latest too on reset (a new document)', async () => {
      const clock = createManualClock(0)
      let scale = 2
      const cache = new PageViewportCache({ call: async () => metrics(scale) }, clock)
      await cache.get()
      scale = 4
      cache.invalidate()
      expect(cache.latest().scale).toBe(2)
      expect((await cache.get()).scale).toBe(4)
      cache.reset()
      expect(cache.latest()).toEqual(UNPINCHED)
    })

    it('keeps the newest read as the latest, whichever answers first; a read of the old document never after a reset', async () => {
      const answers: Array<(v: unknown) => void> = []
      const clock = createManualClock(0)
      const cache = new PageViewportCache({ call: () => new Promise((resolve) => answers.push(resolve)) }, clock)
      const older = cache.get()
      cache.invalidate()
      const newer = cache.get()
      answers[1]!(metrics(4))
      await newer
      answers[0]!(metrics(5))
      expect((await older).scale).toBe(5)
      expect(cache.latest().scale).toBe(4)
      clock.advance(VIEWPORT_CACHE_MS)
      const old = cache.get('')
      cache.reset()
      answers[2]!(metrics(6))
      await old
      expect(cache.latest()).toEqual(UNPINCHED)
    })

    it('answers no pinch when the session cannot be read; without a clock it keeps nothing', async () => {
      const call = vi.fn(async () => {
        throw new Error('gone')
      })
      const cache = new PageViewportCache({ call })
      expect(await cache.get()).toEqual(UNPINCHED)
      await cache.get()
      expect(call).toHaveBeenCalledTimes(2)
    })
  })
})
