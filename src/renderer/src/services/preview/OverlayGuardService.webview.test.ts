// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Tests for the native-view guard with DOM browser pages (engine plan A7): on the `<webview>` engine a
 * browser page is DOM under Erfana's overlays, so no overlay hides it and no still is wanted for it; its
 * gate (collapsed, covered) still applies. A preview in the same window stays occludable.
 */
import { describe, expect, it, vi } from 'vitest'
import type { DOMRectLike } from '../nativeViews/nativeViewGeometry'
import type { NativeViewKind, OcclusionStillState } from './nativeViewKinds'
import { createOverlayGuard, type OcclusionGeometry } from './OverlayGuardService'

const TAB = 'browser-tab-1'
const PANEL = 'browser-panel-1'
const PREVIEW = 'preview-1'
const PAGE: DOMRectLike = { left: 260, top: 120, width: 800, height: 600 }
const CROSSING_MENU: DOMRectLike = { left: 200, top: 140, width: 200, height: 300 }

function makeGuard(pagesInDom: boolean) {
  const browserSent: boolean[] = []
  const previewSent: boolean[] = []
  const world = {
    occluders: [] as Array<DOMRectLike | null>,
    gate: null as 'collapsed' | 'covered' | null,
    livePreviews: [] as string[]
  }
  let occludedListener = (): void => {}
  // The picture is up at once: a page the guard occludes is hidden on the same recompute.
  const stateOf = vi.fn((): OcclusionStillState | null => 'shown')
  const geometry: OcclusionGeometry = {
    hasRectlessOccluder: () => world.occluders.some((rect) => rect === null),
    occluderRects: () => world.occluders.filter((rect): rect is DOMRectLike => rect !== null),
    // A DOM browser page is not a native view: the geometry no longer knows where it is (fail-closed for a native view).
    viewRect: (panelId) => (panelId === PANEL && pagesInDom ? null : PAGE),
    subscribe: () => () => {}
  }
  const browserKind: NativeViewKind = {
    liveViews: () => [{ viewId: TAB, panelId: PANEL }],
    subscribe: () => () => {},
    getGate: () => world.gate,
    subscribeGate: () => () => {},
    setVisibility: (_viewId, visible) => browserSent.push(visible),
    occlusionStill: { stateOf, subscribe: () => () => {} },
    pagesInDom: () => pagesInDom
  }
  const guard = createOverlayGuard({
    isOccluded: () => world.occluders.length > 0,
    subscribeOccluded: (listener) => {
      occludedListener = listener
      return () => {}
    },
    getLivePreviewPanelIds: () => world.livePreviews,
    subscribePreview: () => () => {},
    getPanelGate: () => null,
    subscribeGate: () => () => {},
    setVisibility: (_panelId, visible) => previewSent.push(visible),
    otherKinds: [browserKind],
    occlusionGeometry: geometry
  })
  return { guard, browserSent, previewSent, world, stateOf, fire: () => occludedListener() }
}

describe('native-view guard – DOM browser pages (engine plan A7)', () => {
  it.each([
    ['a menu that crosses the page', CROSSING_MENU],
    ['a dialog (no rect)', null]
  ])('keeps a DOM page shown under %s and asks for no still', (_name, occluder) => {
    const { guard, browserSent, world, stateOf, fire } = makeGuard(true)
    guard.sync(PANEL)
    world.occluders.push(occluder)
    fire()

    expect(browserSent).toEqual([true])
    expect(stateOf).not.toHaveBeenCalled()
    expect(guard.visiblePanelId()).toBe(PANEL)
  })

  it('still hides a native browser page under a dialog, behind its still (the stock engine is unchanged)', () => {
    const { guard, browserSent, world, stateOf, fire } = makeGuard(false)
    guard.sync(PANEL)
    world.occluders.push(null)
    fire()

    expect(browserSent).toEqual([true, false])
    expect(stateOf).toHaveBeenCalledWith(TAB)
  })

  it('keeps the gate on a DOM page: an Erfana page covering it hides it', () => {
    const { guard, browserSent, world } = makeGuard(true)
    world.gate = 'covered'
    guard.sync(PANEL)

    expect(browserSent).toEqual([false])
  })

  it('still hides a preview under a dialog in the same window', () => {
    const { guard, previewSent, world, fire } = makeGuard(true)
    world.livePreviews = [PREVIEW]
    guard.sync(PREVIEW)
    world.occluders.push(null)
    fire()

    expect(previewSent).toEqual([true, false])
  })
})
