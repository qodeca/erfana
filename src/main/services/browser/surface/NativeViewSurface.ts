// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The native back end of {@link BrowserSurface}: the page is a
 * `WebContentsView` in the window's content view, placed by `TabViewFrame`
 * (ADR 0011 decisions 3 and 6). Every call goes straight to the frame, so the
 * seam changes no behaviour (engine plan A2).
 */
import type { WebContents, WebContentsView } from 'electron'
import { TabViewFrame, type ClipView, type FrameHost, type PlaceableView } from '../page/TabViewFrame'
import type { PageMode, PagePlacement, PagePush } from '../page/widthPresetLayout'
import type { BrowserSurface, SurfaceEvents, SurfaceFactory } from './BrowserSurface'

/** A browser page's native view: the type the page-view factory returns. */
export type NativePageView = WebContentsView

/** The page-area parent (an Electron `View`), re-exported for the tab service. */
export type { ClipView }

/** The part of a native view the surface uses: placed by the frame, holding the page's `webContents`. */
export type NativeViewLike = PlaceableView & { readonly webContents: WebContents }

export class NativeViewSurface implements BrowserSurface {
  readonly engine = 'view' as const
  readonly contents: WebContents
  private readonly frame: TabViewFrame

  constructor(deps: { host: FrameHost; view: NativeViewLike; clip: ClipView | null; events: SurfaceEvents }) {
    this.contents = deps.view.webContents
    this.frame = new TabViewFrame({ host: deps.host, view: deps.view, clip: deps.clip, ...deps.events })
  }

  push(push: PagePush, seq: number, visible: boolean): boolean | null {
    return this.frame.push(push, seq, visible)
  }

  isAttached(): boolean {
    return this.frame.isAttached()
  }

  placement(): PagePlacement | null {
    return this.frame.placement()
  }

  watchPlacement(listener: () => void): () => void {
    return this.frame.watchPlacement(listener)
  }

  holdOut(): () => void {
    return this.frame.holdOut()
  }

  setMode(mode: PageMode): void {
    this.frame.setMode(mode)
  }

  get placedScale(): number {
    return this.frame.placedScale
  }

  get currentFit(): BrowserSurface['currentFit'] {
    return this.frame.currentFit
  }

  get placedDevice(): BrowserSurface['placedDevice'] {
    return this.frame.placedDevice
  }

  detach(): void {
    this.frame.detach()
  }
}

/** The surface factory for a native page view in `host`, inside a fresh page-area parent when `createClip` is given. */
export function nativeViewSurface(host: FrameHost, view: NativeViewLike, createClip?: () => ClipView): SurfaceFactory {
  return (events) => new NativeViewSurface({ host, view, clip: createClip?.() ?? null, events })
}
