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
 * A3 limits: only the `'full'` page mode (device and width modes are A4); {@link holdOut} marks the
 * page out for main's readers but the element stays drawn – the device capture that uses it runs only
 * in device mode.
 */
import type { WebContents } from 'electron'
import { logger } from '../../LoggingService'
import { placePageView, type PageMode, type PagePlacement, type PagePush } from '../page/widthPresetLayout'
import type { BrowserSurface, SurfaceEvents, SurfaceFactory } from '../surface/BrowserSurface'

/** What the surface needs of the main window. */
export interface WebviewHost {
  isDestroyed(): boolean
  getContentBounds(): { width: number; height: number }
  readonly webContents: { getZoomFactor(): number }
}

export class WebviewSurface implements BrowserSurface {
  readonly engine = 'webview' as const
  readonly placedScale = 1
  readonly currentFit = null
  readonly placedDevice = null
  private lastSeq = -1
  private last: (PagePush & { readonly visible: boolean }) | null = null
  private placed: PagePlacement | null = null
  private holds = 0
  private warnedMode = false
  private readonly listeners = new Set<() => void>()

  constructor(private readonly host: WebviewHost, readonly contents: WebContents, private readonly events: SurfaceEvents) {}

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
    if (mode === 'full' || this.warnedMode) return
    this.warnedMode = true
    logger.warn('The <webview> page host draws the full page width only (device and width modes come with A4)')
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
    const placed = last.visible && this.holds === 0 ? placePageView(last, 'full', this.host.getContentBounds(), this.host.webContents.getZoomFactor()) : null
    if (placed === null) {
      this.detach()
      return false
    }
    const before = this.placed
    this.placed = placed
    if (before === null) this.events.onShown(true)
    else if (before.view.y !== placed.view.y) this.events.onPageMoved()
    this.changed()
    return true
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/** The factory `BrowserTab` takes for a `<webview>` guest in `host`. */
export function webviewSurface(host: WebviewHost, guest: WebContents): SurfaceFactory {
  return (events) => new WebviewSurface(host, guest, events)
}
