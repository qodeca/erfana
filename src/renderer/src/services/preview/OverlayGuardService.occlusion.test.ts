// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for the native-view guard's rect occlusion and still-gated hide
 * (#530 plan slice 3, UAT 6, QG A1): an occluder with a rect hides only the
 * views it overlaps; a still-backed (browser) view under an overlay goes only
 * once its still picture is shown, its capture failed, or
 * `OCCLUSION_STILL_TIMEOUT_MS` passed; the guard publishes which views want a
 * picture and never re-enters its own recompute through that.
 *
 * The behaviour without rects is pinned, unchanged, by
 * `OverlayGuardService.test.ts` and `OverlayGuardService.browser.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DOMRectLike } from '../nativeViews/nativeViewGeometry'
import type { NativeViewKind, OcclusionStillState } from './nativeViewKinds'
import { createOverlayGuard, OCCLUSION_STILL_TIMEOUT_MS, type OcclusionGeometry } from './OverlayGuardService'

const TAB = 'browser-tab-1'
const PANEL = 'browser-panel-1'
const PREVIEW = 'preview-1'
/** Where the browser page sits: right of a 250 px project tree, below the toolbars. */
const PAGE: DOMRectLike = { left: 260, top: 120, width: 800, height: 600 }
/** The project-tree menu: inside the tree, clear of the page. */
const TREE_MENU: DOMRectLike = { left: 20, top: 140, width: 200, height: 300 }
/** A menu that crosses into the page area. */
const CROSSING_MENU: DOMRectLike = { left: 200, top: 140, width: 200, height: 300 }

interface Harness {
  guard: ReturnType<typeof createOverlayGuard>
  /** Browser visibility sends, in order. */
  browserSent: boolean[]
  previewSent: boolean[]
  world: {
    occluders: Array<DOMRectLike | null>
    stills: Map<string, OcclusionStillState>
    gate: 'collapsed' | 'covered' | null
    viewRects: Map<string, DOMRectLike>
    livePreviews: string[]
  }
  /** Fire the occluder store's notification. */
  fireOccluded: () => void
  /** Fire the still source's notification. */
  fireStill: () => void
  /** How many times the browser kind listed its views (once per recompute). */
  recomputes: () => number
}

function makeGuard(options: { geometry?: boolean; still?: boolean } = {}): Harness {
  const { geometry = true, still = true } = options
  const browserSent: boolean[] = []
  const previewSent: boolean[] = []
  const world: Harness['world'] = {
    occluders: [],
    stills: new Map(),
    gate: null,
    viewRects: new Map([
      [PANEL, PAGE],
      [PREVIEW, PAGE]
    ]),
    livePreviews: []
  }
  let occludedListener = (): void => {}
  let stillListener = (): void => {}
  let listed = 0

  const occlusionGeometry: OcclusionGeometry = {
    hasRectlessOccluder: () => world.occluders.some((rect) => rect === null),
    occluderRects: () => world.occluders.filter((rect): rect is DOMRectLike => rect !== null),
    viewRect: (panelId) => world.viewRects.get(panelId) ?? null,
    subscribe: () => () => {}
  }

  const browserKind: NativeViewKind = {
    liveViews: () => {
      listed += 1
      return [{ viewId: TAB, panelId: PANEL }]
    },
    subscribe: () => () => {},
    getGate: () => world.gate,
    subscribeGate: () => () => {},
    setVisibility: (_viewId, visible) => browserSent.push(visible),
    ...(still
      ? {
          occlusionStill: {
            stateOf: (viewId: string) => world.stills.get(viewId) ?? null,
            subscribe: (listener: () => void) => {
              stillListener = listener
              return () => {
                stillListener = () => {}
              }
            }
          }
        }
      : {})
  }

  const guard = createOverlayGuard({
    isOccluded: () => world.occluders.length > 0,
    subscribeOccluded: (listener) => {
      occludedListener = listener
      return () => {
        occludedListener = () => {}
      }
    },
    getLivePreviewPanelIds: () => world.livePreviews,
    subscribePreview: () => () => {},
    getPanelGate: () => null,
    subscribeGate: () => () => {},
    setVisibility: (_panelId, visible) => previewSent.push(visible),
    otherKinds: [browserKind],
    ...(geometry ? { occlusionGeometry } : {})
  })

  return {
    guard,
    browserSent,
    previewSent,
    world,
    fireOccluded: () => occludedListener(),
    fireStill: () => stillListener(),
    recomputes: () => listed
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('native-view guard – rect occlusion (#530 slice 3)', () => {
  it('keeps the browser page visible under a menu that misses it (the project-tree menu, UAT 6)', () => {
    const { guard, browserSent, world, fireOccluded } = makeGuard()
    guard.sync(PANEL)

    world.occluders.push(TREE_MENU)
    fireOccluded()

    expect(browserSent).toEqual([true])
    expect(guard.visiblePanelId()).toBe(PANEL)
  })

  it('keeps a preview page visible under a menu that misses it', () => {
    const { guard, previewSent, world, fireOccluded } = makeGuard()
    world.livePreviews = [PREVIEW]
    guard.sync(PREVIEW)

    world.occluders.push(TREE_MENU)
    fireOccluded()

    expect(previewSent).toEqual([true])
  })

  it('hides a preview page at once under a menu that crosses it (its cached frame needs no still)', () => {
    const { guard, previewSent, world, fireOccluded } = makeGuard()
    world.livePreviews = [PREVIEW]
    guard.sync(PREVIEW)

    world.occluders.push(CROSSING_MENU)
    fireOccluded()

    expect(previewSent).toEqual([true, false])
  })

  it('keeps the page under a menu that only touches its edge', () => {
    const { guard, browserSent, world, fireOccluded } = makeGuard()
    guard.sync(PANEL)

    world.occluders.push({ left: 60, top: 140, width: 200, height: 100 }) // right edge at 260 = page left
    fireOccluded()

    expect(browserSent).toEqual([true])
  })

  it('treats a rectless occluder as covering every view, even beside a missing menu', () => {
    const { guard, previewSent, world, fireOccluded } = makeGuard()
    world.livePreviews = [PREVIEW]
    guard.sync(PREVIEW)

    world.occluders.push(TREE_MENU, null)
    fireOccluded()

    expect(previewSent).toEqual([true, false])
  })

  it('fails closed when the view’s place is unknown', () => {
    const { guard, previewSent, world, fireOccluded } = makeGuard()
    world.livePreviews = [PREVIEW]
    world.viewRects.delete(PREVIEW)
    guard.sync(PREVIEW)

    world.occluders.push(TREE_MENU)
    fireOccluded()

    expect(previewSent).toEqual([true, false])
  })

  it('without geometry, every occluder covers every view (the old rule)', () => {
    const { guard, previewSent, world, fireOccluded } = makeGuard({ geometry: false })
    world.livePreviews = [PREVIEW]
    guard.sync(PREVIEW)

    world.occluders.push(TREE_MENU)
    fireOccluded()

    expect(previewSent).toEqual([true, false])
  })
})

describe('native-view guard – browser occlusion through the still (#530 slice 3, QG A1)', () => {
  it('keeps the page while its still is pending, and hides it once the still is shown', () => {
    const { guard, browserSent, world, fireOccluded, fireStill } = makeGuard()
    guard.sync(PANEL)

    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    expect(browserSent).toEqual([true])

    world.stills.set(TAB, 'pending')
    fireStill()
    expect(browserSent).toEqual([true])

    world.stills.set(TAB, 'shown')
    fireStill()
    expect(browserSent).toEqual([true, false])
  })

  it('hides the page at once when the capture failed (fail-closed)', () => {
    const { guard, browserSent, world, fireOccluded, fireStill } = makeGuard()
    guard.sync(PANEL)
    world.occluders.push(CROSSING_MENU)
    fireOccluded()

    world.stills.set(TAB, 'failed')
    fireStill()
    expect(browserSent).toEqual([true, false])
  })

  it('hides the page once the still has been pending for the timeout', () => {
    vi.useFakeTimers()
    const { guard, browserSent, world, fireOccluded } = makeGuard()
    guard.sync(PANEL)
    world.occluders.push(null) // a dialog
    world.stills.set(TAB, 'pending')
    fireOccluded()

    vi.advanceTimersByTime(OCCLUSION_STILL_TIMEOUT_MS - 1)
    expect(browserSent).toEqual([true])
    vi.advanceTimersByTime(1)
    expect(browserSent).toEqual([true, false])
  })

  it('shows the page again when the overlay goes, and the next occlusion waits afresh', () => {
    vi.useFakeTimers()
    const { guard, browserSent, world, fireOccluded } = makeGuard()
    guard.sync(PANEL)
    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    vi.advanceTimersByTime(OCCLUSION_STILL_TIMEOUT_MS)
    expect(browserSent).toEqual([true, false])

    world.occluders = []
    fireOccluded()
    expect(browserSent).toEqual([true, false, true])

    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    expect(browserSent).toEqual([true, false, true])
    vi.advanceTimersByTime(OCCLUSION_STILL_TIMEOUT_MS)
    expect(browserSent).toEqual([true, false, true, false])
  })

  it('a kind without a still source is hidden at once, as before', () => {
    const { guard, browserSent, world, fireOccluded } = makeGuard({ still: false })
    guard.sync(PANEL)
    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    expect(browserSent).toEqual([true, false])
  })

  it('publishes the occluded browser views on change only, and keeps a view in the set while its own still covers it', () => {
    const { guard, world, fireOccluded, fireStill } = makeGuard()
    const published: string[][] = []
    guard.subscribeOcclusion((viewIds) => published.push([...viewIds]))
    guard.sync(PANEL)
    expect(published).toEqual([])

    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    expect(published).toEqual([[TAB]])

    // The picture is up and covers the page: the gate turns `covered`.
    world.stills.set(TAB, 'shown')
    world.gate = 'covered'
    fireStill()
    fireOccluded()
    expect(published).toEqual([[TAB]])

    world.occluders = []
    fireOccluded()
    expect(published).toEqual([[TAB], []])
  })

  it('wants no still for a menu that misses the page, an inactive tab, or a collapsed panel', () => {
    const { guard, world, fireOccluded } = makeGuard()
    const published: string[][] = []
    guard.subscribeOcclusion((viewIds) => published.push([...viewIds]))

    guard.sync(PANEL)
    world.occluders.push(TREE_MENU)
    fireOccluded()

    guard.sync('editor-1')
    world.occluders.push(null)
    fireOccluded()

    world.gate = 'collapsed'
    guard.sync(PANEL)

    expect(published).toEqual([])
  })

  it('recomputes once per state change and never re-enters from an occlusion listener', () => {
    const { guard, world, fireOccluded, fireStill, recomputes } = makeGuard()
    let depth = 0
    let maxDepth = 0
    guard.subscribeOcclusion(() => {
      depth += 1
      maxDepth = Math.max(maxDepth, depth)
      depth -= 1
    })
    guard.sync(PANEL)
    const before = recomputes()

    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    expect(recomputes() - before).toBe(1)

    world.stills.set(TAB, 'shown')
    fireStill()
    expect(recomputes() - before).toBe(2)
    expect(maxDepth).toBe(1)
  })

  it('clears its timers on dispose', () => {
    vi.useFakeTimers()
    const { guard, browserSent, world, fireOccluded, recomputes } = makeGuard()
    guard.sync(PANEL)
    world.occluders.push(CROSSING_MENU)
    fireOccluded()
    const before = recomputes()

    guard.dispose()
    vi.advanceTimersByTime(OCCLUSION_STILL_TIMEOUT_MS * 2)
    expect(recomputes()).toBe(before)
    expect(browserSent).toEqual([true])
  })
})
