// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The second {@link BrowserSurface}: a browser tab drawn by a `<webview>` guest in the main window
 * (engine plan A3, `docs/engine/plan/03-app-migration.md` § 3.3; decisions in
 * `docs/engine/a0-design-notes.md`).
 *
 * The renderer owns the element: its body-level page host places it over the panel's placeholder in
 * the same frame and hides it with CSS – nothing is ever re-parented, so the guest never re-attaches.
 * Main moves nothing. It keeps the same pushes the native view gets (`browser-tab:setBounds`) only to
 * know where the page is and whether it shows, so everything that reads {@link placement} (picks,
 * captures, the menu layer) works for both surfaces alike.
 *
 * Page modes (plan A5, 025-FR-012): device mode and the width-only fit place the page exactly as the native
 * view is placed – the same {@link placePageView}, so the fit scale main sends the page and the size it is
 * drawn at agree – and main tells the renderer where the element goes inside its clip (`browser-tab:fit`,
 * {@link pageInClip}); `null` fills the clip (`'full'`). The renderer applies it to the element when it
 * arrives: the clip itself still moves in the renderer's own frame, the element's offset in it one round
 * trip later. {@link holdOut} marks the page out for main's readers only – the element stays drawn, so the
 * device-size capture, which needs the page out of the window, does not run on this engine
 * (`BrowserPicks`).
 */
import type { WebContents } from 'electron'
import type { DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { BrowserRect } from '../../../../shared/ipc/browser-tab-base-schema'
import { placePageView, sameFit, samePageMode, type PageMode, type PagePlacement, type PagePush, type PlacementFit } from '../page/widthPresetLayout'
import type { BrowserSurface, SurfaceEvents, SurfaceFactory } from '../surface/BrowserSurface'
import { BROWSER_TAB_EVENTS } from '../../../../shared/ipc/browser-tab-channels'
import { PageFitEventSchema } from '../../../../shared/ipc/browser-tab-schema'
import type { TabHost } from '../BrowserTab'
import { sendTabEvent } from '../tabEventSend'
import type { WindowKeyGuards } from '../input/keyGuard'
import { handStrayReleasesToWindow } from './strayRelease'

/** What the surface needs of the main window. */
export interface WebviewHost {
  isDestroyed(): boolean
  getContentBounds(): { width: number; height: number }
  readonly webContents: { getZoomFactor(): number }
}

export class WebviewSurface implements BrowserSurface {
  readonly engine = 'webview' as const
  private lastSeq = -1
  private last: (PagePush & { readonly visible: boolean }) | null = null
  private placed: PagePlacement | null = null
  private holds = 0
  private mode: PageMode = 'full'
  private fit: PlacementFit | null = null
  /** The element's rectangle last sent (JSON), so each change goes out once. */
  private sentPage = 'null'
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly host: WebviewHost,
    readonly contents: WebContents,
    private readonly events: SurfaceEvents,
    /** Where the page element goes in its clip (`browser-tab:fit`); `null` fills the clip. */
    private readonly sendPage: (page: BrowserRect | null) => void = () => undefined
  ) {}

  /** The scale the page is placed for: below 1 while fitted, 1 otherwise (kept while hidden, as the native frame does). */
  get placedScale(): number {
    return this.fit?.scale ?? 1
  }

  get currentFit(): PlacementFit | null {
    return this.fit
  }

  get placedDevice(): DeviceProfileId | null {
    return this.placed !== null && this.mode !== 'full' && 'device' in this.mode ? this.mode.device.id : null
  }

  push(push: PagePush, seq: number, visible: boolean): boolean | null {
    if (seq <= this.lastSeq) return null
    this.lastSeq = seq
    this.last = { bounds: push.bounds, clip: push.clip, visible }
    return this.apply()
  }

  isAttached(): boolean {
    return this.placed !== null
  }

  placement(): PagePlacement | null {
    return this.placed
  }

  windowZoom(): number {
    return this.host.webContents.getZoomFactor() || 1
  }

  watchPlacement(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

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

  setMode(mode: PageMode): void {
    if (samePageMode(mode, this.mode)) return
    this.mode = mode
    if (this.last !== null) this.apply()
  }

  detach(): void {
    if (this.placed === null) return
    this.placed = null
    this.events.onShown(false)
    this.changed()
  }

  private apply(): boolean | null {
    const last = this.last
    if (last === null || this.host.isDestroyed()) return null
    const zoom = this.host.webContents.getZoomFactor()
    const placed = last.visible && this.holds === 0 ? placePageView(last, this.mode, this.host.getContentBounds(), zoom) : null
    if (placed === null) {
      this.detach()
      return false
    }
    const before = this.placed
    this.placed = placed
    this.placeElement(this.mode === 'full' ? null : pageInClip(placed, last.bounds, zoom))
    if (!sameFit(this.fit, placed.fit)) {
      this.fit = placed.fit
      this.events.onPlacement(placed.fit)
    }
    if (before === null) this.events.onShown(true)
    else if (before.view.y !== placed.view.y) this.events.onPageMoved()
    this.changed()
    return true
  }

  private placeElement(page: BrowserRect | null): void {
    const json = JSON.stringify(page)
    if (json === this.sentPage) return
    this.sentPage = json
    this.sendPage(page)
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * Where the placed page view goes inside the renderer's clip, in the window's CSS px: the clip is the
 * pushed `bounds` (`pageHostLayer.place`), the view is in DIP, and Erfana's zoom turns one into the other.
 */
export function pageInClip(placed: PagePlacement, bounds: BrowserRect, hostZoom: number): BrowserRect {
  const zoom = Number.isFinite(hostZoom) && hostZoom > 0 ? hostZoom : 1
  const { view } = placed
  return { x: view.x / zoom - bounds.x, y: view.y / zoom - bounds.y, width: view.width / zoom, height: view.height / zoom }
}

/** The factory `BrowserTab` takes for tab `tabId`'s `<webview>` guest in `host`; the element's place goes to `host` only. */
export function webviewSurface(host: TabHost, guest: WebContents, tabId: string): SurfaceFactory {
  const sendPage = (page: BrowserRect | null): void => sendTabEvent(host, BROWSER_TAB_EVENTS.fit, PageFitEventSchema, { tabId, page })
  return (events) => new WebviewSurface(host, guest, events, sendPage)
}

/**
 * A `<webview>` page's input features in its window, as one tab feature: the window's key guard (engine plan A4) and
 * the stray release (A10).
 */
export function guestInputFeature(
  keyGuards: Pick<WindowKeyGuards, 'watch'>,
  host: TabHost,
  guest: WebContents
): { name: string; detach: () => void } {
  const unwatch = keyGuards.watch(host.id, host.webContents, guest)
  const unhand = handStrayReleasesToWindow(guest, host)
  return {
    name: 'keyGuard',
    detach: () => {
      unwatch?.()
      unhand()
    }
  }
}
