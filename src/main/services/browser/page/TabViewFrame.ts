// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A browser tab's page view in its window (spec 025, 025-FR-007, 025-FR-012;
 * ADR 0011 decisions 3 and 6): shown, hidden and placed for the tab's width
 * preset.
 *
 * - **Pushes.** The renderer's `bounds` pushes carry a sequence number; one
 *   older than the last applied is dropped, as the preview does.
 * - **Hidden tabs keep their page** (025-FR-007): hidden – or a rectangle
 *   that clamps to nothing – takes the view out of the window; it is never
 *   destroyed.
 * - **The page area parent** (ADR 0011 decision 6): the page view sits inside
 *   a parent `View` whose bounds are the page area. It does **not** clip on
 *   macOS (#497), so nothing relies on it: the view itself never leaves the
 *   area (`widthPresetLayout.ts`). Without one (unit tests), the page view
 *   goes straight into the window.
 * - **Page mode** (025-FR-012, #499 plan § 1.1): {@link TabViewFrame.setMode}
 *   re-places the view at once from the last push, without waiting for the
 *   renderer. `PageDeviceMode` owns the mode; the frame never holds it.
 * - **Fit** (#497, #499 plan § 1.7): each placement's fit – the device scale,
 *   or the width-only shrink – is reported through
 *   {@link TabViewFrameDeps.onPlacement} only when it changes (pushes come
 *   every animation frame), and is kept while the tab is hidden: a hidden
 *   page (a menu open over its still image) keeps its layout, and the next
 *   show re-places it anyway.
 *
 * The page's top edge in DIP is tracked for the click guard: a move while
 * shown is reported (025-FR-047). Every change of the placement – placed,
 * moved, resized, taken out – is reported to {@link TabViewFrame.watchPlacement}'s
 * listeners (the live pick outline follows the page with it).
 */
import type { DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { RectLike } from '../../preview/previewBoundsClamp'
import { windowViewStack } from '../../windowViews/WindowViewStack'
import { placePageView, samePageMode, type PageMode, type PagePlacement, type PagePush, type PlacementFit } from './widthPresetLayout'

/** The part of an Electron `View` the frame places. */
export interface PlaceableView {
  setBounds(bounds: RectLike): void
}

/** The page area parent: an Electron `View` that holds the page view (it does not clip on macOS). */
export interface ClipView extends PlaceableView {
  addChildView(view: never): void
}

/** The window the frame lives in. */
export interface FrameHost {
  isDestroyed(): boolean
  getContentBounds(): { width: number; height: number }
  readonly contentView: { addChildView(view: never): void; removeChildView(view: never): void }
  readonly webContents: { getZoomFactor(): number }
}

export interface TabViewFrameDeps {
  readonly host: FrameHost
  readonly view: PlaceableView
  /** The page area parent; `null` puts the page view straight into the window. */
  readonly clip: ClipView | null
  /** The view went into (true) or out of (false) the window. */
  readonly onShown: (shown: boolean) => void
  /** A shown page's top edge moved (a row above it appeared or went). */
  readonly onPageMoved: () => void
  /** The placed page's fit changed (the device scale, the width-only shrink, or `null`). Called only on a change. */
  readonly onPlacement: (fit: PlacementFit | null) => void
}

export class TabViewFrame {
  private attached = false
  private lastSeq = -1
  private last: (PagePush & { readonly visible: boolean }) | null = null
  private mode: PageMode = 'full'
  private placed: PagePlacement | null = null
  private fit: PlacementFit | null = null
  private readonly placementListeners = new Set<() => void>()
  /** Holds that keep the view out of the window ({@link holdOut}). */
  private holds = 0

  constructor(private readonly deps: TabViewFrameDeps) {
    deps.clip?.addChildView(deps.view as never)
  }

  /**
   * The scale the view is placed for: below 1 while fitted, 1 otherwise.
   * Under device mode the page reaches it once its metrics are answered
   * (`PageDeviceMode.drawnScale`, what coordinates use – never this). Kept while hidden.
   */
  get placedScale(): number {
    return this.fit?.scale ?? 1
  }

  /** Whether the view is in its window now. */
  isAttached(): boolean {
    return this.attached
  }

  /** Where the page area parent and the page view are now, in DIP; `null` while hidden. */
  placement(): PagePlacement | null {
    return this.attached ? this.placed : null
  }

  /**
   * Apply the renderer's push. A push older than the last applied is
   * dropped.
   *
   * @returns whether the page is shown after the push, or `null` when the
   *   push was dropped (stale, or the window is gone)
   */
  push(push: PagePush, seq: number, visible: boolean): boolean | null {
    if (seq <= this.lastSeq) return null
    this.lastSeq = seq
    this.last = { bounds: push.bounds, clip: push.clip, visible }
    return this.apply()
  }

  /**
   * Call `listener` after each change of {@link placement}; returns the
   * unsubscribe. A listener must not throw.
   */
  watchPlacement(listener: () => void): () => void {
    this.placementListeners.add(listener)
    return () => this.placementListeners.delete(listener)
  }

  /** The fit of the last placement (kept while hidden), or `null`. */
  get currentFit(): PlacementFit | null {
    return this.fit
  }

  /**
   * The device the view is placed at now, or `null` while it is out (held out, hidden, below the fit floor)
   * or not in device mode: only then does {@link currentFit} hold that device's scale.
   */
  get placedDevice(): DeviceProfileId | null {
    return this.placed !== null && this.mode !== 'full' && 'device' in this.mode ? this.mode.device.id : null
  }

  /** Change the page mode and re-place the view from the last push. */
  setMode(mode: PageMode): void {
    if (samePageMode(mode, this.mode)) return
    this.mode = mode
    if (this.last !== null) this.apply()
  }

  /**
   * Keep the view out of the window until the returned release is called (#499): the device-size capture
   * draws the page at its full device size for a moment, so it runs only while the view is out and the
   * still image covers the page area. Pushes meanwhile are kept and applied at the last release.
   * The release is idempotent.
   */
  holdOut(): () => void {
    this.holds += 1
    this.detach()
    let released = false
    return () => {
      if (released) return
      released = true
      this.holds -= 1
      if (this.holds === 0 && this.last !== null) this.apply()
    }
  }

  /** Take the view out of the window; the page keeps running. */
  detach(): void {
    this.placed = null
    if (!this.attached) return
    this.attached = false
    this.deps.onShown(false)
    const host = this.deps.host
    // Through the window's view stack, which owns every page add and remove (#530 QG A5).
    if (!host.isDestroyed()) windowViewStack(host).remove(this.topView())
    this.placementChanged()
  }

  private apply(): boolean | null {
    const host = this.deps.host
    const last = this.last
    if (last === null || host.isDestroyed()) return null
    const placed = last.visible && this.holds === 0
      ? placePageView(last, this.mode, host.getContentBounds(), host.webContents.getZoomFactor())
      : null
    if (placed === null) {
      this.detach()
      return false
    }
    const movedFrom = this.placed?.view.y ?? null
    this.placed = placed
    if (this.deps.clip === null) {
      this.deps.view.setBounds(placed.view)
    } else {
      this.deps.clip.setBounds(placed.clip)
      this.deps.view.setBounds(placed.viewInClip)
    }
    this.applyFit(placed.fit)
    if (movedFrom !== null && movedFrom !== placed.view.y) this.deps.onPageMoved()
    if (!this.attached) {
      // The stack re-adds the menu layer after the page, so a layer is never under it (#530 QG A5).
      windowViewStack(host).add(this.topView(), 'page')
      this.attached = true
      this.deps.onShown(true)
    }
    this.placementChanged()
    return true
  }

  private applyFit(fit: PlacementFit | null): void {
    if (sameFit(this.fit, fit)) return
    this.fit = fit
    this.deps.onPlacement(fit)
  }

  private placementChanged(): void {
    for (const listener of [...this.placementListeners]) listener()
  }

  /** What goes into the window: the page area parent, or the page view without one. */
  private topView(): PlaceableView {
    return this.deps.clip ?? this.deps.view
  }
}

function sameFit(a: PlacementFit | null, b: PlacementFit | null): boolean {
  if (a === null || b === null) return a === b
  if (a.kind !== b.kind || a.scale !== b.scale) return false
  return a.kind === 'device' || (b.kind === 'width' && a.width === b.width && a.height === b.height)
}
