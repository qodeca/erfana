// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which native views are on screen now, and where (#530, plan slice 2 step 3,
 * QG F3).
 *
 * A built-in browser page and an HTML preview page each run in a native
 * `WebContentsView` that the OS composites ABOVE all of Erfana's DOM, so any
 * Erfana surface that must stay visible – the app tooltip, and later the
 * native-view guard's rect occlusion, the menu router and toast routing – has
 * to steer clear of those rectangles. This module is the ONE place that
 * answers the question; no other module reads the two sources below for
 * geometry.
 *
 * SOURCES.
 * - Where: `usePreviewViewportStore` – one rect per hosting panel, published
 *   while the panel is the visible tab and its view is live, cleared when it
 *   stops being either (both kinds publish there: `usePreviewBounds` and
 *   `useBrowserBounds`).
 * - Which kind: `browserViewBounds` – a panel that hosts a registered browser
 *   tab is a browser view; any other published panel is an HTML preview.
 *
 * "VISIBLE" IS WHERE THE VIEW IS OR WOULD BE. The rect is deliberately not
 * keyed on the native-view guard's output (a view hidden for occlusion keeps
 * its rect): the guard will read this module to decide occlusion, so keying it
 * on the guard's decision would feed back into itself (see the store's
 * "NO FEEDBACK LOOP" note). Steering clear of a briefly hidden view costs
 * nothing; drawing under a live one hides the surface. A rect with no area is
 * not a view on screen and is left out.
 *
 * Pure core plus a production instance: {@link createNativeViewGeometry} takes
 * its sources, so every case is a table entry in the test.
 */
import { usePreviewViewportStore, type PreviewRect } from '../../stores/usePreviewViewportStore'
import { browserViewBounds } from '../browser/browserViewBounds'
import { browserPagesInDom } from '../browser/pageHost/pagesInDom'

/** The subset of a `DOMRect` this module reads, in CSS pixels, viewport-relative. */
export interface DOMRectLike {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Which kind of page a native view holds. */
export type NativeViewKind = 'browser' | 'preview'

/** One native view on screen: its kind, its hosting panel id, and where it sits. */
export interface NativeViewRect {
  readonly kind: NativeViewKind
  /** The editor panel that hosts the view. */
  readonly id: string
  readonly rect: DOMRectLike
}

/** What {@link createNativeViewGeometry} reads. */
export interface NativeViewGeometrySources {
  /** Rect per hosting panel id, for panels whose native view is placed on screen. */
  readonly rects: () => ReadonlyMap<string, PreviewRect>
  /** The browser tab hosted by `panelId`, or `null` when the panel hosts none. */
  readonly browserTabOf: (panelId: string) => string | null
  /** Hears every change to the rects; returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Browser pages are DOM in this window (the `<webview>` engine, engine plan A7): they are not native
   * views, so a browser panel's rect is left out and only HTML previews count. Absent means never.
   */
  readonly browserPagesInDom?: () => boolean
}

/** The geometry answers every consumer uses. */
export interface NativeViewGeometry {
  /** Every native view on screen now, in the order the panels published them. */
  visibleNativeRects: () => readonly NativeViewRect[]
  /** Whether `rect` overlaps any native view on screen (touching edges do not overlap). */
  intersectsNativeView: (rect: DOMRectLike) => boolean
  /** Hears a native view appear, move or go; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void
}

const NONE: readonly NativeViewRect[] = []

/**
 * Whether two rects share any area. Rects that only touch along an edge do
 * not: a surface may sit flush against a page without being under it.
 *
 * @param a - One rect
 * @param b - The other rect
 * @returns `true` when the rects overlap by more than an edge
 */
export function rectsOverlap(a: DOMRectLike, b: DOMRectLike): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
}

function hasArea(rect: DOMRectLike): boolean {
  return rect.width > 0 && rect.height > 0
}

/**
 * Builds the geometry answers around their sources.
 *
 * @param sources - {@link NativeViewGeometrySources}
 * @returns {@link NativeViewGeometry}
 *
 * @example
 * ```ts
 * const geometry = createNativeViewGeometry({ rects: () => map, browserTabOf: () => null, subscribe })
 * geometry.intersectsNativeView({ left: 10, top: 10, width: 120, height: 24 })
 * ```
 */
export function createNativeViewGeometry(sources: NativeViewGeometrySources): NativeViewGeometry {
  const visibleNativeRects = (): readonly NativeViewRect[] => {
    const rects = sources.rects()
    if (rects.size === 0) return NONE
    const found: NativeViewRect[] = []
    const browserInDom = sources.browserPagesInDom?.() === true
    for (const [id, rect] of rects) {
      if (!hasArea(rect)) continue
      const kind: NativeViewKind = sources.browserTabOf(id) === null ? 'preview' : 'browser'
      if (kind === 'browser' && browserInDom) continue
      found.push({ kind, id, rect })
    }
    return found
  }

  return {
    visibleNativeRects,
    intersectsNativeView: (rect) => hasArea(rect) && visibleNativeRects().some((view) => rectsOverlap(rect, view.rect)),
    subscribe: sources.subscribe
  }
}

/** The production geometry, read from the live store and the browser bounds owner. */
export const nativeViewGeometry: NativeViewGeometry = createNativeViewGeometry({
  rects: () => usePreviewViewportStore.getState().rects,
  browserTabOf: (panelId) => browserViewBounds.tabOf(panelId),
  subscribe: (listener) => usePreviewViewportStore.subscribe(listener),
  browserPagesInDom
})

/**
 * Every native view on screen now (production sources).
 *
 * @returns The views, or a stable empty array
 */
export function visibleNativeRects(): readonly NativeViewRect[] {
  return nativeViewGeometry.visibleNativeRects()
}

/**
 * Whether `rect` overlaps a native view on screen now (production sources).
 *
 * @param rect - Viewport-relative CSS-pixel rect, as `getBoundingClientRect()` reports
 * @returns `true` when anything Erfana draws there would be under a page
 */
export function intersectsNativeView(rect: DOMRectLike): boolean {
  return nativeViewGeometry.intersectsNativeView(rect)
}
