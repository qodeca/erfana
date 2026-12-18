// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The native-view guard's contract: what it reads ({@link OverlayGuardDeps})
 * and what it offers ({@link IOverlayGuard}). The behaviour is documented on
 * the guard itself (`OverlayGuardService.ts`, which re-exports these types).
 */
import type { NativeViewGate, NativeViewKind } from './nativeViewKinds'
import type { OcclusionGeometry } from './nativeViewOcclusion'

/**
 * Why one preview panel's page must stay hidden (see {@link NativeViewGate}).
 *
 * One term, three stores: each has a single writer, so none can overwrite or
 * lift another's hide (see `usePreviewCollapsedStore`).
 */
export type PreviewPanelGate = NativeViewGate

/**
 * Everything the guard needs from the outside world.
 *
 * Injected rather than imported so the guard is testable with plain fakes and
 * so the "only `setVisibility` caller" invariant is a single, movable seam. The
 * production wiring in {@link getOverlayGuard} passes the real stores + bridge.
 */
export interface OverlayGuardDeps {
  /**
   * @returns `true` while any overlay currently occludes the preview.
   * Reads the *live* occluder counts (synchronous), matching the store getter.
   */
  isOccluded: () => boolean
  /**
   * Why one panel's page must stay hidden, or null.
   *
   * REQUIRED, not optional. An optional dep defaulting to "never gated" fails
   * OPEN — the page stays visible over a permission prompt — and this is the one
   * input where the safe default is the restrictive one.
   *
   * When both apply, the chrome gate is returned: it is the one with a
   * user-visible explanation in the band.
   */
  getPanelGate: (panelId: string) => PreviewPanelGate | null
  /**
   * Notify on gate changes – either store behind {@link getPanelGate} – so the
   * guard recomputes. Returns an unsubscribe.
   */
  subscribeGate: (listener: () => void) => () => void
  /**
   * Subscribe to occluder-count changes.
   * @param listener - Called (no args) after any occluder count changes.
   * @returns An unsubscribe function.
   */
  subscribeOccluded: (listener: () => void) => () => void
  /**
   * @returns The panel ids of every live preview (each owning its own
   * `WebContentsView`). Derived from the preview store's per-panel load state —
   * a panel is live once it has left `'idle'` and until it is removed or
   * suspended.
   */
  getLivePreviewPanelIds: () => readonly string[]
  /**
   * Subscribe to preview-store changes (load state, panel add/remove).
   * @param listener - Called (no args) after any preview-store change.
   * @returns An unsubscribe function.
   */
  subscribePreview: (listener: () => void) => () => void
  /**
   * Fire-and-forget visibility send to main. In production this is
   * `previewGateway.setVisibility` — the ONE permitted call site.
   * @param panelId - The live preview panel.
   * @param visible - Whether the view should be shown.
   * @param reason - Advisory cause, for main-side logging.
   */
  setVisibility: (panelId: string, visible: boolean, reason: string) => void
  /**
   * Subscribe to main's report of what it ACTUALLY did with a view.
   *
   * The guard writes `lastVisible` optimistically, at send time, and re-sends
   * only on a change — so a send that main drops, or that Chromium does not
   * honour, is permanent. Nothing corrected it until an unrelated transition,
   * and the symptom is a preview panel that is simply black and stays black.
   *
   * This is the reconciliation. Optional, because a caller with no bridge is
   * strictly no worse off than before it existed.
   *
   * @param listener - Called with what main applied, per panel.
   * @returns An unsubscribe function.
   */
  subscribeVisibilityApplied?: (
    listener: (panelId: string, visible: boolean) => void
  ) => () => void
  /**
   * Native views of other kinds – the built-in browser's tab views – each
   * with its own list, gate and visibility send ({@link NativeViewKind}).
   * The occlusion and the active tab above apply to them unchanged.
   *
   * Optional, and still fail-closed: a kind's views are shown only by this
   * guard (`browserViewBounds` starts every view hidden), so a kind left out
   * is never shown, rather than shown over an overlay.
   */
  otherKinds?: readonly NativeViewKind[]
  /**
   * Rect occlusion (#530 slice 3). Optional and fail-closed: without it every
   * occluder covers every view, as before.
   */
  occlusionGeometry?: OcclusionGeometry
}

/**
 * Public surface of the overlay guard.
 *
 * @see {@link createOverlayGuard} to build one, {@link getOverlayGuard} for the
 * production singleton.
 */
export interface IOverlayGuard {
  /**
   * Records the currently active dockview tab and recomputes visibility.
   *
   * Called from `EditorAreaSplitPanel`'s `onDidActivePanelChange` (item 80): a
   * tab switch changes no occluder count, so without this the "hide the preview
   * when you switch away / show it when you switch back" path has no trigger
   * (design §1.8 X18). Also safe to call after any external state change to
   * force a recompute.
   *
   * @param activeTabId - The active tab's panel id, or `null` when none.
   */
  sync: (activeTabId: string | null) => void
  /**
   * The live panel this guard last told main to SHOW, or `null` when it shows
   * none. The splitter drag freeze asks, so it hides only a page that is on
   * screen (issue #124, part 1 §1.5).
   *
   * The guard's belief, not main's: a lost message is corrected by the
   * reconcile against `visibilityApplied`, not here.
   *
   * @returns The shown panel's id, or `null`
   */
  visiblePanelId: () => string | null
  /**
   * Hear which views of a still-backed kind an overlay occludes now (active,
   * not collapsed), so a subscriber outside the guard can hold their still
   * pictures. Called at the end of a recompute, only when the set changed;
   * the listener must not call back into the guard synchronously.
   *
   * @param listener - Gets the occluded view ids
   * @returns An unsubscribe function
   */
  subscribeOcclusion: (listener: (viewIds: ReadonlySet<string>) => void) => () => void
  /** Detaches both store subscriptions and clears the still timers. Idempotent. */
  dispose: () => void
}
