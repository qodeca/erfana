// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which native views an overlay occludes, and when a still-backed one may go
 * (#530 plan slice 3, UAT 6, QG A1) – the occlusion half of the native-view
 * guard (`OverlayGuardService.ts`), which stays the single owner of show/hide
 * and calls in here from its recompute.
 *
 * - {@link overlayCovers}: an occluder without a rect (dialog, settings,
 *   full-screen overlay, drag) covers every view; one with a rect (a context
 *   menu) covers only the views it overlaps. Fail-closed: no geometry, or a
 *   view whose place is unknown, counts as covered.
 * - {@link OcclusionStillWaits}: an occluded still-backed view (the built-in
 *   browser) is hidden only once its still picture is shown, its capture
 *   failed, or {@link OCCLUSION_STILL_TIMEOUT_MS} passed – so a failed or slow
 *   capture never leaves an overlay under a live page. It also publishes which
 *   views want a picture, for the subscriber that takes it
 *   (`browserOcclusionStill.ts`).
 */
import { rectsOverlap, type DOMRectLike } from '../nativeViews/nativeViewGeometry'
import type { OcclusionStillSource } from './nativeViewKinds'

/**
 * Longest an occluded still-backed view stays on screen waiting for its
 * picture. Past it the view is hidden anyway: the area may show Erfana's
 * background, but the overlay is readable.
 */
export const OCCLUSION_STILL_TIMEOUT_MS = 150

/** Where the occluders sit and where each view sits. Production reads the occluder store and `nativeViewGeometry`. */
export interface OcclusionGeometry {
  /** An occluder without a rect is registered: it covers every view. */
  hasRectlessOccluder: () => boolean
  /** The rects of the occluders that carry one. */
  occluderRects: () => readonly DOMRectLike[]
  /** Where the view hosted by `panelId` sits, or `null` when it is not placed on screen. */
  viewRect: (panelId: string) => DOMRectLike | null
  /** Notified when a view moves, appears or goes. */
  subscribe: (listener: () => void) => () => void
}

/**
 * Whether the registered occluders cover the view hosted by `panelId`. Ask
 * only while some occluder is registered.
 *
 * @param geometry - The rect reads, or `undefined` for the old whole-window rule
 * @param panelId - The view's hosting panel
 * @returns `true` when the view must count as occluded
 */
export function overlayCovers(geometry: OcclusionGeometry | undefined, panelId: string): boolean {
  if (geometry === undefined || geometry.hasRectlessOccluder()) return true
  const rects = geometry.occluderRects()
  if (rects.length === 0) return true
  const view = geometry.viewRect(panelId)
  if (view === null) return true
  return rects.some((rect) => rectsOverlap(rect, view))
}

/**
 * The picture waits of occluded still-backed views, and the published set of
 * views that want one. Owned by one guard; `onTimeout` is its recompute.
 */
export class OcclusionStillWaits {
  /** The views that want a picture, as last published. */
  private published: ReadonlySet<string> = new Set()
  private readonly listeners = new Set<(viewIds: ReadonlySet<string>) => void>()
  /** Per occluded view, the timer that ends its wait. */
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Occluded views whose wait ran out. */
  private readonly timedOut = new Set<string>()

  constructor(private readonly onTimeout: () => void) {}

  /**
   * Whether an occluded still-backed view may go: its picture is on screen,
   * its capture failed, or its wait ran out.
   *
   * @param still - The kind's picture states
   * @param viewId - The view
   * @returns `true` when the view should be hidden for its occlusion
   */
  settled(still: OcclusionStillSource, viewId: string): boolean {
    const state = still.stateOf(viewId)
    return state === 'shown' || state === 'failed' || this.timedOut.has(viewId)
  }

  /**
   * Start the wait of a newly occluded view and drop the wait of one no longer
   * occluded (its next occlusion waits afresh); then tell the listeners when
   * the set changed. Call last in a recompute, after every send, so a listener
   * sees a settled guard.
   *
   * @param wanted - The still-backed views occluded now
   */
  update(wanted: ReadonlySet<string>): void {
    for (const [viewId, timer] of this.timers) {
      if (wanted.has(viewId)) continue
      clearTimeout(timer)
      this.timers.delete(viewId)
      this.timedOut.delete(viewId)
    }
    for (const viewId of wanted) {
      if (this.timers.has(viewId)) continue
      this.timers.set(
        viewId,
        setTimeout(() => {
          this.timedOut.add(viewId)
          this.onTimeout()
        }, OCCLUSION_STILL_TIMEOUT_MS)
      )
    }
    if (wanted.size === this.published.size && [...wanted].every((viewId) => this.published.has(viewId))) return
    this.published = wanted
    for (const listener of [...this.listeners]) listener(wanted)
  }

  /**
   * Hear the set of views that want a picture, on change only.
   *
   * @param listener - Gets the view ids; must not call back into the guard synchronously
   * @returns An unsubscribe function
   */
  subscribe(listener: (viewIds: ReadonlySet<string>) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Clear every timer and listener. Idempotent. */
  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.timedOut.clear()
    this.listeners.clear()
  }
}
