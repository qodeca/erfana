// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer of one app window (#530 plan slice 12 steps 2–5, design
 * D14): menus, dropdowns and the toast stack drawn ABOVE a live page view, so
 * the page stays on screen and live around them instead of being swapped for
 * a picture.
 *
 * Two pre-warmed layer views per window, one per surface kind (QG A4): the
 * `menu` view and the `toast` view, each with its own bounds sized exactly
 * to its surface – a sticky toast and an open menu never share one rectangle
 * that would cover the page between them (a layer takes clicks at its
 * transparent pixels too).
 *
 * **Two-phase open** (QG M4): the model, with its `revision`, goes to the
 * hidden view first; the page lays it out and reports its size for that
 * revision; only then does main place it (`menuPlacement.ts`, the function
 * the DOM host uses), set the bounds to exactly that rect and show it. A size
 * report for an older revision is dropped. No size within
 * {@link MEASURE_TIMEOUT_MS} fails the open (`dismissed`, reason `failed`), so
 * the main window falls back to its DOM menu and the still picture.
 *
 * **Focus** (QG A9 layer half): a shown menu takes keyboard focus. Before a
 * `chosen` or a `dismissed` is forwarded, the main window's `webContents`
 * takes keyboard focus back, so a dialog the item opens mounts with the keys
 * in the main window and a closed menu's opener gets focus back; so does a
 * menu the window closes while the layer holds the keys ({@link close}). The toast
 * view is never focused; if a click focuses it, focus goes straight back to
 * the main window (SEC-6).
 *
 * **Closing**: Escape and Tab in the layer (when dismissible), the layer
 * losing focus (a click anywhere else – the main window or a page), the
 * window losing focus, and a press on a browser page while the menu is open
 * ({@link pagePress}; the press is dropped).
 *
 * **Clickjacking** (SEC-6): every show and every changed item set re-arms the
 * layer's 500 ms pointer guard; no consent prompt is ever drawn here (the
 * model has no such item kind).
 */
import type { Clock, TimerHandle } from '../../../shared/clock'
import {
  MenuLayerEventSchema,
  type DismissReason,
  type LayerReport,
  type MenuLayerEvent,
  type MenuLayerStatus,
  type MenuModel,
  type MenuOpenRequest,
  type MenuUpdateRequest,
  type ToastsRequest
} from '../../../shared/ipc/menu-layer-schema'
import { placeMenu, toDipBounds, type PlacementRect } from '../../../shared/menuLayer/menuPlacement'
import { logger } from '../LoggingService'
import type { LayerKeySource, LayerSurfaceView, LayerViewEvents } from './layerView'

/** Longest wait for the hidden layer's size report before an open fails. */
export const MEASURE_TIMEOUT_MS = 400

/** The part of the app window the host touches. */
export interface MenuLayerWindow {
  isDestroyed(): boolean
  /** Whether the window is the active one: a menu's view takes the keys only then, since `focus()` raises it. */
  isFocused(): boolean
  readonly webContents: {
    isDestroyed(): boolean
    focus(): void
    getZoomFactor(): number
    send(channel: string, payload: unknown): void
  }
}

/** One open layer menu. */
interface OpenMenu {
  readonly surfaceId: string
  model: MenuModel
  readonly request: MenuOpenRequest
  shown: boolean
  /** The layer had keyboard focus since it was shown: a later blur closes the menu. */
  focused: boolean
  /** An item was chosen; the main window owns focus until it updates or closes the menu. */
  chosen: boolean
  /**
   * An update arrived after a chosen item: the window kept the menu open (the
   * item's action was refused, for one), so the next placement gives the
   * layer the keys back – else the menu is keyboard-dead and Escape unheard.
   */
  refocus: boolean
  timer: TimerHandle | undefined
}

/** The toast stack while it is drawn in the layer. */
interface ShownToasts {
  readonly request: Extract<ToastsRequest, { model: object }>
  shown: boolean
  ids: string
}

export interface MenuLayerHostDeps {
  readonly window: MenuLayerWindow
  /** Build a layer view of `surface`, its events wired to the host. */
  readonly createView: (surface: 'menu' | 'toast', events: LayerViewEvents) => LayerSurfaceView
  readonly clock: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout'>
  /** The channel events go to the main window on. */
  readonly eventChannel: string
  /** Whether the Select-mode label can be drawn over the page on this platform (`pickLabelWindow`). */
  readonly labelSupported: boolean
  /**
   * Whether keyboard focus just moved to a page that is loading a new document it was not given focus for
   * (`previewLoadFocusGuard`): that move is Chromium's, not the reader's, so an open menu takes focus back.
   */
  readonly focusTakenByLoad?: () => boolean
}

export class MenuLayerHost {
  private readonly menuView: LayerSurfaceView
  private readonly toastView: LayerSurfaceView
  private menu: OpenMenu | null = null
  private toasts: ShownToasts | null = null
  private destroyed = false
  /** The menu view holds keyboard focus now. */
  private menuViewFocused = false
  /** The shown menu's bounds in the window's content area (DIP), or null. */
  private shownMenuBounds: { x: number; y: number; width: number; height: number } | null = null
  private readonly menuBoundsListeners = new Set<() => void>()

  constructor(private readonly deps: MenuLayerHostDeps) {
    this.menuView = deps.createView('menu', {
      report: (report) => this.onMenuReport(report),
      readyChanged: (ready) => this.onReadyChanged('menu', ready),
      focusChanged: (focused) => {
        this.menuViewFocused = focused
        this.onMenuFocus(focused)
      }
    })
    this.toastView = deps.createView('toast', {
      report: (report) => this.onToastReport(report),
      readyChanged: (ready) => this.onReadyChanged('toast', ready),
      focusChanged: (focused) => {
        // Toasts never take focus (SEC-6): a click that focused the view hands it straight back.
        if (focused) this.focusWindow()
      }
    })
  }

  /** Which layers can draw now. */
  status(): MenuLayerStatus {
    return { menu: this.menuView.isReady(), toast: this.toastView.isReady(), label: this.deps.labelSupported }
  }

  /** The menu view's keys: a browser key in a layer menu acts as in a DOM menu (`appWindowBrowserKeys.ts`). */
  menuKeySource(): LayerKeySource | null {
    return this.destroyed ? null : this.menuView.keySource()
  }

  /** Whether a layer menu is open (being measured or shown). */
  isMenuOpen(): boolean {
    return this.menu !== null
  }

  /**
   * Where the open menu is drawn now, in the window's content area (DIP), or null while none shows. The Select
   * outline's child window floats above the whole window and cuts this out, so it never crosses the menu (UAT U12).
   */
  menuBounds(): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null {
    return this.shownMenuBounds
  }

  /** Call `listener` after {@link menuBounds} changes; returns the unsubscribe. A listener must not throw. */
  watchMenuBounds(listener: () => void): () => void {
    this.menuBoundsListeners.add(listener)
    return () => this.menuBoundsListeners.delete(listener)
  }

  /** The views, for the test hook. */
  views(): { readonly menu: LayerSurfaceView; readonly toast: LayerSurfaceView } {
    return { menu: this.menuView, toast: this.toastView }
  }

  /** Open a menu: phase one sends the model to the hidden view; {@link onMenuReport} shows it. */
  open(request: MenuOpenRequest): void {
    if (this.destroyed) return
    if (this.menu !== null && this.menu.surfaceId !== request.surfaceId) this.dismiss('replaced', false)
    if (!this.menuView.isReady()) {
      this.emit({ kind: 'dismissed', surfaceId: request.surfaceId, revision: request.menu.revision, reason: 'failed' })
      return
    }
    this.clearTimer()
    this.menu = { surfaceId: request.surfaceId, model: request.menu, request, shown: false, focused: false, chosen: false, refocus: false, timer: undefined }
    this.menuView.setZoomFactor(this.zoom())
    // Hidden, the view lays the menu out in the window's room, so nothing wraps for want of space.
    this.menuView.setBounds(toDipBounds({ left: 0, top: 0, ...request.viewport }, this.zoom()))
    this.measure(request.menu)
  }

  /** The open menu's items changed: a new revision is laid out and placed again. */
  update(request: MenuUpdateRequest): void {
    const menu = this.menu
    if (menu === null || menu.surfaceId !== request.surfaceId) return
    menu.model = request.menu
    if (menu.chosen) menu.refocus = true
    menu.chosen = false
    this.measure(request.menu)
  }

  /**
   * The main window closed the menu `surfaceId` (it unmounted): hide it, no event. When the layer still held the
   * keys – the window closed it on a key the layer handed on (Ctrl/Cmd+L) or on a page change – the main window takes
   * them back, as when a DOM menu unmounts: a hidden view keeps no keyboard.
   */
  close(surfaceId: string): void {
    if (this.menu === null || this.menu.surfaceId !== surfaceId) return
    const hadKeys = this.menuViewFocused
    this.hideMenu()
    if (hadKeys) this.focusWindow()
  }

  /** Draw the toast stack in the toast layer, or hide it (`model: null`). */
  setToasts(request: ToastsRequest): void {
    if (this.destroyed) return
    if (request.model === null) {
      this.hideToasts()
      return
    }
    if (!this.toastView.isReady()) return
    const ids = request.model.toasts.map((toast) => toast.id).join('\n')
    const changed = this.toasts?.ids !== ids
    this.toasts = { request, shown: this.toasts?.shown ?? false, ids }
    this.toastView.setZoomFactor(this.zoom())
    if (!this.toasts.shown) this.toastView.setBounds(toDipBounds({ left: 0, top: 0, ...request.viewport }, this.zoom()))
    this.toastView.send({ surface: 'toast', model: request.model })
    // A new or changed set of toasts: a press meant for what was there before is not taken (SEC-6).
    if (changed) this.toastView.armPointerGuard()
  }

  /**
   * A browser page took a press while a layer menu is open (ADR 0011 decision
   * 16, `before-mouse-event`): the menu closes and the press is dropped.
   *
   * @returns `true` when the press was taken here (the caller drops it)
   */
  pagePress(): boolean {
    if (this.menu === null) return false
    if (!this.menu.model.dismissible.outside) return true
    this.dismiss('outside', false)
    return true
  }

  /**
   * The app window lost focus: an open menu closes – one still being laid out too, since showing it would focus its
   * view, and `webContents.focus()` raises the window over the app the reader went to.
   */
  windowBlurred(): void {
    if (this.menu?.model.dismissible.blur === true) this.dismiss('blur', false)
  }

  /**
   * The main window's page started a new document or its renderer is gone
   * (`menuLayerWindows.ts`, QG-6): no surface it opened may stay drawn over
   * the window. The menu and the toasts hide with no event – the page that
   * would hear one is going, and the next page starts with nothing open.
   */
  hideAll(): void {
    if (this.destroyed) return
    this.hideMenu()
    this.toasts = null
    this.toastView.setVisible(false)
    this.toastView.send({ surface: 'toast', model: null })
  }

  /** The window is closing. */
  destroy(): void {
    this.destroyed = true
    this.clearTimer()
    this.menu = null
    this.setMenuBounds(null)
    this.menuBoundsListeners.clear()
    this.toasts = null
    this.menuView.destroy()
    this.toastView.destroy()
  }

  private measure(model: MenuModel): void {
    this.clearTimer()
    this.menuView.send({ surface: 'menu', model })
    const menu = this.menu
    if (menu === null) return
    const revision = model.revision
    menu.timer = this.deps.clock.setTimeout(() => {
      if (this.menu !== menu || menu.model.revision !== revision) return
      logger.warn('Menu layer gave no size in time; the window falls back to its own menu', { timeoutMs: MEASURE_TIMEOUT_MS })
      this.dismiss('failed', false)
    }, MEASURE_TIMEOUT_MS)
  }

  private onMenuReport(report: LayerReport): void {
    const menu = this.menu
    if (menu === null) return
    // Every report belongs to one revision; one for an older model is stale.
    if ('revision' in report && report.revision !== menu.model.revision) return
    switch (report.kind) {
      case 'size':
        this.place(menu, { width: report.width, height: report.height })
        return
      case 'chosen':
        if (!menu.shown || report.index >= menu.model.items.length) return
        menu.chosen = true
        // The main window takes the keys first, so a dialog the item opens gets them (QG A9).
        this.focusWindow()
        this.emit({ kind: 'chosen', surfaceId: menu.surfaceId, revision: report.revision, index: report.index })
        return
      case 'dismissed':
        if (report.reason === 'escape' && !menu.model.dismissible.esc) return
        if (report.reason === 'tab' && !menu.model.dismissible.outside) return
        this.dismiss(report.reason, true)
        return
      default:
    }
  }

  private place(menu: OpenMenu, size: { width: number; height: number }): void {
    this.clearTimer()
    const rect: PlacementRect = placeMenu(menu.request.anchor, size, menu.request.viewport)
    const bounds = toDipBounds(rect, this.zoom())
    this.menuView.setBounds(bounds)
    // A newly shown menu or a changed item set: the pointer guard starts again (SEC-6).
    this.menuView.armPointerGuard()
    const refocus = !menu.shown || menu.refocus
    menu.refocus = false
    if (!menu.shown) {
      menu.shown = true
      this.menuView.setVisible(true)
    }
    this.setMenuBounds(bounds)
    if (refocus && menu.model.initialFocus !== 'none') this.focusMenu(menu)
    this.emit({ kind: 'shown', surfaceId: menu.surfaceId, revision: menu.model.revision, rect })
  }

  /**
   * Give the menu's view the keys – only while the window is the active one: `webContents.focus()` would pull the
   * window in front of the app the reader is in. Otherwise the menu takes them when the window is focused again
   * ({@link windowFocused}).
   */
  private focusMenu(menu: OpenMenu): void {
    if (this.deps.window.isDestroyed() || !this.deps.window.isFocused()) {
      menu.refocus = true
      return
    }
    this.menuView.focus()
  }

  /** The app window became the active one: a shown menu still waiting for the keys takes them. */
  windowFocused(): void {
    const menu = this.menu
    if (menu === null || !menu.shown || !menu.refocus || menu.chosen || menu.model.initialFocus === 'none') return
    menu.refocus = false
    this.menuView.focus()
  }

  private onMenuFocus(focused: boolean): void {
    const menu = this.menu
    if (menu === null || !menu.shown) return
    if (focused) {
      menu.focused = true
      return
    }
    if (!menu.focused || menu.chosen) return
    // A page that loads a new document takes focus as it commits – a save under an open comment window reloads
    // the preview (#530). Not the reader's move: the menu keeps the keys.
    if (this.deps.focusTakenByLoad?.() === true) {
      this.menuView.focus()
      return
    }
    // Focus went elsewhere – a click on the window or a page: the menu closes, focus stays where it went.
    if (menu.model.dismissible.blur) this.dismiss('outside', false)
  }

  private onToastReport(report: LayerReport): void {
    const toasts = this.toasts
    if (toasts === null) return
    switch (report.kind) {
      case 'size': {
        if (report.revision !== toasts.request.model.revision) return
        const { placement, viewport } = toasts.request
        const top = Math.max(0, placement.bottom - report.height)
        const left = Math.max(0, Math.min(placement.left, viewport.width - report.width))
        this.toastView.setBounds(toDipBounds({ left, top, width: report.width, height: report.height }, this.zoom()))
        if (!toasts.shown) {
          toasts.shown = true
          this.toastView.armPointerGuard()
          this.toastView.setVisible(true)
        }
        return
      }
      case 'toastAction':
      case 'toastClosed':
        this.emit({ kind: report.kind, id: report.id })
        return
      default:
    }
  }

  private dismiss(reason: DismissReason, refocus: boolean): void {
    const menu = this.menu
    if (menu === null) return
    this.hideMenu()
    // Escape or Tab in the layer: the keys go back to the main window, whose opener takes focus.
    if (refocus) this.focusWindow()
    this.emit({ kind: 'dismissed', surfaceId: menu.surfaceId, revision: menu.model.revision, reason })
  }

  private hideMenu(): void {
    this.clearTimer()
    this.menu = null
    this.menuView.setVisible(false)
    this.menuView.send({ surface: 'menu', model: null })
    this.setMenuBounds(null)
  }

  private setMenuBounds(bounds: { x: number; y: number; width: number; height: number } | null): void {
    const was = this.shownMenuBounds
    const same = was === bounds || (was !== null && bounds !== null && was.x === bounds.x && was.y === bounds.y && was.width === bounds.width && was.height === bounds.height)
    if (same) return
    this.shownMenuBounds = bounds
    for (const listener of this.menuBoundsListeners) listener()
  }

  private hideToasts(): void {
    if (this.toasts === null) return
    this.toasts = null
    this.toastView.setVisible(false)
    this.toastView.send({ surface: 'toast', model: null })
  }

  private onReadyChanged(surface: 'menu' | 'toast', ready: boolean): void {
    if (!ready && surface === 'menu' && this.menu !== null) this.dismiss('failed', false)
    if (!ready && surface === 'toast') this.toasts = null
    this.emit({ kind: 'status', status: this.status() })
  }

  private clearTimer(): void {
    if (this.menu?.timer !== undefined) {
      this.deps.clock.clearTimeout(this.menu.timer)
      this.menu.timer = undefined
    }
  }

  /**
   * The app window's live `webContents`, or `null` once the window or its page is gone.
   *
   * Reads `window.isDestroyed()` first: on a destroyed `BrowserWindow` the
   * `webContents` read itself throws "Object has been destroyed" – which, from
   * the views' teardown in {@link destroy} during a window close, was an
   * uncaught main-process exception whose error dialog stalled the quit.
   */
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
    // After destroy() the window is closing: nobody is listening, and its views' teardown reports "not ready".
    if (this.destroyed) return
    const contents = this.liveContents()
    if (contents === null) return
    if (!MenuLayerEventSchema.safeParse(event).success) {
      logger.error('Dropped a menu-layer event that does not match its schema', undefined, { kind: event.kind })
      return
    }
    contents.send(this.deps.eventChannel, event)
  }
}
