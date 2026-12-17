// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Overlay occluder store (Issue #74, work item 61; rects: #530 slice 3).
 *
 * Tracks every overlay currently on screen as an ENTRY – its
 * {@link OccluderKind} and, optionally, the rect it covers – and exposes
 * {@link OverlayOccluderState.isOccluded} plus the two rect reads the
 * native-view guard (`OverlayGuardService`) consumes to decide which live
 * `WebContentsView`s must hide (design §1.8, §5(d)):
 *
 * - {@link OverlayOccluderState.hasRectlessOccluder} – an entry without a rect
 *   (a dialog, settings, a full-screen overlay, a drag) covers EVERY view;
 * - {@link OverlayOccluderState.occluderRects} – an entry with a rect (a
 *   context menu) covers only the views that rect overlaps (#530 UAT 6: the
 *   project-tree menu blanked a browser page it never reached).
 *
 * With no rects anywhere the behaviour is the old counting store's.
 *
 * Two views of the same entries exist on purpose:
 *
 * 1. **Live entries** — a module-private map mutated *synchronously* by
 *    register/release/unregister/setRect. The getters read these, so a caller
 *    that just registered sees the truth immediately (needed by the dev
 *    assertion).
 * 2. **Published snapshot** — the `counts`/`version` fields on the store, written
 *    only inside a `queueMicrotask` flush. Subscribers are notified from here.
 *
 * The split is what delivers the **microtask coalescing** the design requires
 * (§1.8 NEW-10): `BaseDialog.registerOpenDialog` calls `unregisterOpenDialog`
 * first as a dedupe, and a `zIndex`-change effect runs cleanup (unregister → 0)
 * then body (register → 1) inside one React commit. Publishing on every
 * synchronous mutation would emit a spurious `0` between the two — a hide/show
 * flap, a wasted `capturePage` and a visible flash. By deferring the publish to
 * a single microtask that reads the *final* live entries, a synchronous
 * unregister→register pair collapses to exactly one notification carrying the
 * settled value, and the intermediate `0` is never observed. A rect change
 * publishes the same way (the `version` bump), so a moved menu is re-read.
 */

import { create } from 'zustand'

/**
 * The closed set of overlay classes that can occlude the preview view.
 *
 * `reason` on `preview:setVisibility` is a bounded free string, NOT this enum,
 * on purpose (design §3.1 X14): a closed enum on the IPC boundary fails *open* —
 * adding a kind while forgetting the enum would drop the visibility message and
 * silently leave the preview painted over a new overlay. This union is the
 * renderer-internal producer key only.
 *
 * - `dialog`   — any `BaseDialog` (item 63)
 * - `settings` — the settings overlay
 * - `toast`    — an actionable toast (item 64)
 * - `menu`     — the shared context menu (item 66)
 * - `overlay`  — the image-viewer full-screen overlay (item 67)
 * - `drag`     — an in-flight drag-and-drop overlay
 */
export type OccluderKind = 'dialog' | 'settings' | 'toast' | 'menu' | 'overlay' | 'drag'

/**
 * The window area an occluder covers, in CSS pixels, viewport-relative – what
 * `getBoundingClientRect()` reports. Structurally the geometry module's
 * `DOMRectLike`; declared here so the store imports nothing from `services/`.
 */
export interface OccluderRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Handle of one registered occluder, for {@link OverlayOccluderState.setRect} and {@link OverlayOccluderState.release}. */
export type OccluderId = number

/** One overlay on screen: its kind and, when it covers only part of the window, where. */
interface OccluderEntry {
  readonly kind: OccluderKind
  /** `null` covers the whole window (every native view). */
  rect: OccluderRect | null
}

/**
 * Z-index at or above which an element is assumed to occlude the preview.
 *
 * Mirrors `--z-modal` (1000) from `styles/design-tokens.css`; kept as a numeric
 * literal because design tokens are CSS custom properties not readable from TS.
 * Used only by the dev-mode assertion below — never for styling — so a small
 * drift from the token is a diagnostics-only concern, not a visual one.
 */
export const OVERLAY_BASE_ZINDEX = 1000

/**
 * Live entries by id, mutated synchronously by register/release/unregister/setRect.
 *
 * Module-private (not stored on the zustand state) precisely so that mutating
 * it does NOT notify subscribers — notification is deferred to the microtask
 * flush that reads this map's settled value. Insertion order is registration
 * order, which {@link OverlayOccluderState.unregister} relies on.
 */
const liveEntries = new Map<OccluderId, OccluderEntry>()

/** The next {@link OccluderId}; never reused within a session. */
let nextId: OccluderId = 1

/** Guards against scheduling more than one microtask flush per tick. */
let flushScheduled = false

/**
 * Reactive slice + imperative API of the occluder store.
 *
 * `counts`/`version` are the *published* snapshot; treat them as read-only and
 * prefer the {@link OverlayOccluderState.isOccluded} getter over inspecting
 * `counts` directly.
 */
export interface OverlayOccluderState {
  /** Published per-kind counts of the live entries, replaced on each microtask flush. */
  counts: Readonly<Partial<Record<OccluderKind, number>>>
  /** Bumped on every flush so store-level subscribers fire exactly once per tick. */
  version: number
  /**
   * Adds an occluder of `kind` and schedules a coalesced publish.
   * @param kind - The overlay class being shown.
   * @param rect - Where it covers; omitted (or `null`) covers the whole window.
   * @returns The entry's id, for {@link setRect} and {@link release}.
   */
  register: (kind: OccluderKind, rect?: OccluderRect | null) => OccluderId
  /**
   * Removes the entry `id` and schedules a coalesced publish. Safe to call for
   * an id already gone.
   * @param id - What {@link register} returned.
   */
  release: (id: OccluderId) => void
  /**
   * Removes the most recently registered entry of `kind`, preferring one
   * without a rect – the counting API's callers (`register(kind)` /
   * `unregister(kind)` pairs) never own a rect entry. Safe to call when no
   * entry of `kind` exists.
   * @param kind - The overlay class being hidden.
   */
  unregister: (kind: OccluderKind) => void
  /**
   * Moves (or widens to the whole window, with `null`) the entry `id` and
   * schedules a coalesced publish; nothing happens for an unknown id or an
   * unchanged rect.
   * @param id - What {@link register} returned.
   * @param rect - The new area, or `null` for the whole window.
   */
  setRect: (id: OccluderId, rect: OccluderRect | null) => void
  /**
   * @returns `true` while any occluder is registered.
   * Reads the *live* entries, so it reflects synchronous calls made in the
   * same tick before the microtask flush.
   */
  isOccluded: () => boolean
  /** @returns `true` while an occluder without a rect – covering every view – is registered (live). */
  hasRectlessOccluder: () => boolean
  /** @returns The rects of the occluders that carry one (live), in registration order. */
  occluderRects: () => readonly OccluderRect[]
  /**
   * Removes every entry and resets the published snapshot. Intended for tests
   * and hard teardown; production code manages entries via the calls above.
   */
  reset: () => void
}

/**
 * Whether any occluder is registered.
 * @returns `true` if at least one entry is live.
 */
function computeOccluded(): boolean {
  return liveEntries.size > 0
}

/**
 * Per-kind counts of the live entries, the published shape.
 * @returns A fresh counts object; kinds with no entry are absent.
 */
function countByKind(): Partial<Record<OccluderKind, number>> {
  const counts: Partial<Record<OccluderKind, number>> = {}
  for (const { kind } of liveEntries.values()) counts[kind] = (counts[kind] ?? 0) + 1
  return counts
}

/**
 * Whether two rects (either may be the whole window) are the same area.
 * @param a - One rect, or `null`
 * @param b - The other rect, or `null`
 * @returns `true` when they cover the same area
 */
function sameRect(a: OccluderRect | null, b: OccluderRect | null): boolean {
  if (a === null || b === null) return a === b
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

/**
 * A frozen copy, so a caller mutating the rect it passed cannot move an entry
 * without a publish.
 * @param rect - The caller's rect, or `null`/`undefined`
 * @returns The copy, or `null`
 */
function copyRect(rect: OccluderRect | null | undefined): OccluderRect | null {
  if (rect === null || rect === undefined) return null
  return Object.freeze({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
}

export const useOverlayOccluderStore = create<OverlayOccluderState>((set) => {
  /**
   * Publishes the settled live entries to subscribers, at most once per tick.
   * Reads `liveEntries` at flush time, so any number of synchronous mutations
   * in the same tick collapse to a single notification with the final value.
   */
  const scheduleFlush = (): void => {
    if (flushScheduled) return
    flushScheduled = true
    queueMicrotask(() => {
      flushScheduled = false
      set((state) => ({ counts: countByKind(), version: state.version + 1 }))
    })
  }

  return {
    counts: {},
    version: 0,

    register: (kind, rect) => {
      const id = nextId++
      liveEntries.set(id, { kind, rect: copyRect(rect) })
      scheduleFlush()
      return id
    },

    release: (id) => {
      if (!liveEntries.delete(id)) return
      scheduleFlush()
    },

    unregister: (kind) => {
      let latestRectless: OccluderId | null = null
      let latest: OccluderId | null = null
      for (const [id, entry] of liveEntries) {
        if (entry.kind !== kind) continue
        latest = id
        if (entry.rect === null) latestRectless = id
      }
      const found = latestRectless ?? latest
      if (found !== null) liveEntries.delete(found)
      // Published even when nothing was removed, as the counting store did.
      scheduleFlush()
    },

    setRect: (id, rect) => {
      const entry = liveEntries.get(id)
      const next = copyRect(rect)
      if (entry === undefined || sameRect(entry.rect, next)) return
      entry.rect = next
      scheduleFlush()
    },

    isOccluded: () => computeOccluded(),

    hasRectlessOccluder: () => {
      for (const { rect } of liveEntries.values()) if (rect === null) return true
      return false
    },

    occluderRects: () => {
      const rects: OccluderRect[] = []
      for (const { rect } of liveEntries.values()) if (rect !== null) rects.push(rect)
      return rects
    },

    reset: () => {
      liveEntries.clear()
      flushScheduled = false
      set({ counts: {}, version: 0 })
    }
  }
})

/**
 * Dev-mode hook point for the design's high-z-index assertion (§1.8).
 *
 * An element painted at or above {@link OVERLAY_BASE_ZINDEX} that does NOT
 * register an occluder would sit over the preview view invisibly to the guard —
 * the preview would keep repainting behind it. Call this when such an element
 * mounts to surface the wiring gap during development.
 *
 * In production this is a no-op (tree-shaken by the `import.meta.env.DEV`
 * guard), so it is safe to leave in hot paths. It reads the *live* occluder
 * state so a same-tick `register` counts.
 *
 * @param zIndex - The mounting element's effective z-index.
 * @param label - Optional element description used in the warning message.
 *
 * @example
 * ```ts
 * useEffect(() => {
 *   devAssertOccluderForZIndex(10000, 'MyCustomOverlay')
 * }, [])
 * ```
 */
export function devAssertOccluderForZIndex(zIndex: number, label = 'element'): void {
  if (!import.meta.env.DEV) return
  if (zIndex >= OVERLAY_BASE_ZINDEX && !computeOccluded()) {
    console.warn(
      `[overlay-occluder] ${label} mounted at z-index ${zIndex} (>= ${OVERLAY_BASE_ZINDEX}) ` +
        'while no occluder is registered. The preview view will not hide behind it. ' +
        'Wire a useOccluder(kind, active) for this overlay.'
    )
  }
}
