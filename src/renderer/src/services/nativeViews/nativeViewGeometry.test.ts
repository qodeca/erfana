// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PreviewRect } from '../../stores/usePreviewViewportStore'
import { usePreviewViewportStore } from '../../stores/usePreviewViewportStore'
import { browserViewBounds } from '../browser/browserViewBounds'
import {
  createNativeViewGeometry,
  intersectsNativeView,
  rectsOverlap,
  visibleNativeRects,
  type DOMRectLike
} from './nativeViewGeometry'

const rect = (left: number, top: number, width: number, height: number): PreviewRect => ({ left, top, width, height })

function geometryOf(rects: ReadonlyArray<[string, PreviewRect]>, browserPanels: readonly string[] = []) {
  const map = new Map(rects)
  return createNativeViewGeometry({
    rects: () => map,
    browserTabOf: (panelId) => (browserPanels.includes(panelId) ? `tab-of-${panelId}` : null),
    subscribe: () => () => undefined
  })
}

describe('nativeViewGeometry (#530 slice 2, QG F3)', () => {
  it('lists nothing when no view is placed', () => {
    expect(geometryOf([]).visibleNativeRects()).toEqual([])
  })

  it('merges browser and preview views into one list, each with its kind and panel id', () => {
    const geometry = geometryOf(
      [
        ['preview-a', rect(0, 40, 400, 300)],
        ['browser-panel-1', rect(400, 80, 500, 600)]
      ],
      ['browser-panel-1']
    )
    expect(geometry.visibleNativeRects()).toEqual([
      { kind: 'preview', id: 'preview-a', rect: rect(0, 40, 400, 300) },
      { kind: 'browser', id: 'browser-panel-1', rect: rect(400, 80, 500, 600) }
    ])
  })

  it('leaves out a view with no area (a collapsed or unplaced page)', () => {
    const geometry = geometryOf([
      ['preview-a', rect(0, 0, 0, 300)],
      ['preview-b', rect(0, 0, 300, 0)],
      ['preview-c', rect(10, 10, 20, 20)]
    ])
    expect(geometry.visibleNativeRects().map((view) => view.id)).toEqual(['preview-c'])
  })

  describe('intersectsNativeView', () => {
    const geometry = geometryOf([['preview-a', rect(100, 100, 200, 100)]])
    const cases: ReadonlyArray<[string, DOMRectLike, boolean]> = [
      ['inside', rect(150, 150, 10, 10), true],
      ['overlapping the top edge by 1 px', rect(150, 80, 10, 21), true],
      ['flush above the top edge', rect(150, 80, 10, 20), false],
      ['flush left of the left edge', rect(80, 150, 20, 10), false],
      ['flush below the bottom edge', rect(150, 200, 10, 10), false],
      ['flush right of the right edge', rect(300, 150, 10, 10), false],
      ['covering the whole view', rect(0, 0, 1000, 1000), true],
      ['far away', rect(600, 600, 10, 10), false],
      ['with no area, inside', rect(150, 150, 0, 0), false]
    ]
    it.each(cases)('%s', (_name, probe, expected) => {
      expect(geometry.intersectsNativeView(probe)).toBe(expected)
    })

    it('is false with no views at all', () => {
      expect(geometryOf([]).intersectsNativeView(rect(0, 0, 10, 10))).toBe(false)
    })
  })

  it('rectsOverlap is symmetric', () => {
    const a = rect(0, 0, 10, 10)
    const b = rect(5, 5, 10, 10)
    expect(rectsOverlap(a, b)).toBe(true)
    expect(rectsOverlap(b, a)).toBe(true)
  })

  describe('production instance', () => {
    afterEach(() => {
      usePreviewViewportStore.setState({ rects: new Map() })
      browserViewBounds.unregister('browser-tab-geo')
    })

    it('reads the viewport store and the browser bounds owner, and hears the store change', () => {
      const listener = vi.fn()
      const unsubscribe = usePreviewViewportStore.subscribe(listener)
      browserViewBounds.register('browser-tab-geo', 'browser-panel-geo')
      usePreviewViewportStore.getState().setRect('browser-panel-geo', rect(0, 0, 50, 50))
      usePreviewViewportStore.getState().setRect('preview-geo', rect(60, 0, 50, 50))
      unsubscribe()
      expect(listener).toHaveBeenCalled()
      expect(visibleNativeRects()).toEqual([
        { kind: 'browser', id: 'browser-panel-geo', rect: rect(0, 0, 50, 50) },
        { kind: 'preview', id: 'preview-geo', rect: rect(60, 0, 50, 50) }
      ])
      expect(intersectsNativeView(rect(40, 40, 5, 5))).toBe(true)
      usePreviewViewportStore.getState().clearRect('browser-panel-geo')
      expect(intersectsNativeView(rect(40, 40, 5, 5))).toBe(false)
    })
  })
})
