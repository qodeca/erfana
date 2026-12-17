// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The find layer of one app window (owner UAT, 2026-12-16; ADR 0011's menu
 * layer, #530 D14): a browser tab's find bar drawn ABOVE its live page, at
 * the page's top-right corner, so the page neither moves nor is swapped for
 * a picture while the reader searches.
 *
 * It is the toast layer's pattern, not the menu's: the view draws a POINTER
 * copy only. The field that holds the keyboard, the screen-reader text and
 * every action stay in the main window's own find bar; the main window sends
 * that bar's state as a data-only model and this view mirrors it.
 *
 * - **Never focused**: a press that focuses the view hands the keys straight
 *   back to the main window, as the toast view does (SEC-6) – so no key is
 *   ever typed into a layer page, and the window's key routing is unchanged.
 * - **Two-phase show**: the model goes to the hidden view, the page reports
 *   its size for that revision, and only then is the view placed (its right
 *   edge and top on the given corner) and shown. No size within
 *   {@link MEASURE_TIMEOUT_MS}, or a view that is not ready, is a `failed`
 *   event: the main window then draws its own bar in a band above the page.
 * - **Clickjacking** (SEC-6): the show arms the view's pointer guard.
 *
 * Its own view, below the menu and toast views (`menuLayerWindows.ts`
 * registers it first), so a menu opened near the bar is drawn over it.
 */
import type { Clock, TimerHandle } from '../../../shared/clock'
import { MenuLayerEventSchema, type FindRequest, type LayerReport, type MenuLayerEvent } from '../../../shared/ipc/menu-layer-schema'
import { toDipBounds } from '../../../shared/menuLayer/menuPlacement'
import { logger } from '../LoggingService'
import type { LayerSurfaceView, LayerViewEvents } from './layerView'
import { MEASURE_TIMEOUT_MS, type MenuLayerWindow } from './MenuLayerHost'

/** The bar while the main window wants it drawn. */
type FindShown = Extract<FindRequest, { model: object }>

/** A rect in the window's content area, DIP. */
type ContentBounds = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface FindLayerDeps {
  readonly window: MenuLayerWindow
  /** Build the `find` layer view, its events wired to this layer. */
  readonly createView: (events: LayerViewEvents) => LayerSurfaceView
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  /** The channel events go to the main window on. */
  readonly eventChannel: string
}

export class FindLayer {
  private readonly view: LayerSurfaceView
  private request: FindShown | null = null
  private visible = false
  private timer: TimerHandle | undefined
  private destroyed = false
  /** The shown bar's bounds in the window's content area (DIP), or null. */
  private shownBounds: ContentBounds | null = null
  private readonly boundsListeners = new Set<() => void>()

  constructor(private readonly deps: FindLayerDeps) {
    this.view = deps.createView({
      report: (report) => this.onReport(report),
      readyChanged: (ready) => {
        if (!ready && this.request !== null) this.fail()
      },
      focusChanged: (focused) => {
        // The copy never holds the keys: a press that focused the view hands them straight back.
        if (focused) this.focusWindow()
      }
    })
  }

  /** The view, for the test hook. */
  layerView(): LayerSurfaceView {
    return this.view
  }

  /**
   * Where the bar is drawn now, in the window's content area (DIP), or null while it is hidden. The Select
   * outline's and label's child windows float above the whole window and keep off it (UAT U15).
   */
  findBounds(): ContentBounds | null {
    return this.shownBounds
  }

  /** Call `listener` after {@link findBounds} changes; returns the unsubscribe. A listener must not throw. */
  watchFindBounds(listener: () => void): () => void {
    this.boundsListeners.add(listener)
    return () => this.boundsListeners.delete(listener)
  }

  /** Draw the bar over the page, keep it in step with a later model or corner, or hide it (`model: null`). */
  set(request: FindRequest): void {
    if (this.destroyed) return
    if (request.model === null) {
      this.hideAll()
      return
    }
    if (!this.view.isReady()) {
      this.fail()
      return
    }
    this.request = request
    this.view.setZoomFactor(this.zoom())
    if (!this.visible) {
      // Hidden, the view lays the bar out in the window's room; the size report places it.
      this.view.setBounds(toDipBounds({ left: 0, top: 0, ...request.viewport }, this.zoom()))
      this.armTimer()
    }
    this.view.send({ surface: 'find', model: request.model })
  }

  /** Hide the bar with no event: the window asked, or its page is going (`layerPageWatch.ts`). */
  hideAll(): void {
    if (this.destroyed) return
    this.clearTimer()
    this.request = null
    this.visible = false
    this.view.setVisible(false)
    this.view.send({ surface: 'find', model: null })
    this.setShownBounds(null)
  }

  /** The window is closing. */
  destroy(): void {
    this.destroyed = true
    this.clearTimer()
    this.request = null
    this.shownBounds = null
    this.boundsListeners.clear()
    this.view.destroy()
  }

  private onReport(report: LayerReport): void {
    const request = this.request
    if (request === null) return
    if (report.kind === 'size') {
      // A size for an older model is stale: the next one is on its way.
      if (report.revision !== request.model.revision) return
      this.place(request, report.width, report.height)
      return
    }
    if (report.kind !== 'findAction' || !this.visible) return
    // The main window takes the keys first, so its field can take focus and the action runs there.
    this.focusWindow()
    this.emit({ kind: 'findAction', control: report.control })
  }

  private place(request: FindShown, width: number, height: number): void {
    this.clearTimer()
    const left = Math.max(0, request.placement.right - width)
    const top = Math.max(0, request.placement.top)
    const bounds = toDipBounds({ left, top, width, height }, this.zoom())
    this.view.setBounds(bounds)
    if (this.visible) {
      this.setShownBounds(bounds)
      return
    }
    this.visible = true
    this.view.armPointerGuard()
    this.view.setVisible(true)
    this.setShownBounds(bounds)
    this.emit({ kind: 'find', state: 'shown' })
  }

  private setShownBounds(bounds: ContentBounds | null): void {
    const was = this.shownBounds
    const same = was === bounds || (was !== null && bounds !== null && was.x === bounds.x && was.y === bounds.y && was.width === bounds.width && was.height === bounds.height)
    if (same) return
    this.shownBounds = bounds
    for (const listener of this.boundsListeners) listener()
  }

  /** The bar cannot be drawn here: hide what there is and tell the window, which draws its own. */
  private fail(): void {
    this.hideAll()
    this.emit({ kind: 'find', state: 'failed' })
  }

  private armTimer(): void {
    if (this.timer !== undefined) return
    this.timer = this.deps.clock.setTimeout(() => {
      this.timer = undefined
      if (this.request === null || this.visible) return
      logger.warn('Find layer gave no size in time; the window draws its own find bar', { timeoutMs: MEASURE_TIMEOUT_MS })
      this.fail()
    }, MEASURE_TIMEOUT_MS)
  }

  private clearTimer(): void {
    if (this.timer === undefined) return
    this.deps.clock.clearTimeout(this.timer)
    this.timer = undefined
  }

  /** The app window's live `webContents`, or `null` once the window or its page is gone (see `MenuLayerHost`). */
  private liveContents(): MenuLayerWindow['webContents'] | null {
    if (this.deps.window.isDestroyed()) return null
    const contents = this.deps.window.webContents
    return contents.isDestroyed() ? null : contents
  }

  private zoom(): number {
    return this.liveContents()?.getZoomFactor() ?? 1
  }

  private focusWindow(): void {
    this.liveContents()?.focus()
  }

  private emit(event: MenuLayerEvent): void {
    if (this.destroyed) return
    const contents = this.liveContents()
    if (contents === null) return
    if (!MenuLayerEventSchema.safeParse(event).success) {
      logger.error('Dropped a find-layer event that does not match its schema', undefined, { kind: event.kind })
      return
    }
    contents.send(this.deps.eventChannel, event)
  }
}
