// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The seam between a browser tab and the thing that draws its page
 * (engine plan A2, `docs/engine/plan/03-app-migration.md` § 3.5, task P1).
 *
 * `BrowserTab`, the picks, device mode, page focus and the test hooks talk to a
 * `BrowserSurface`, never to a `WebContentsView` or `TabViewFrame` directly
 * (ESLint `no-restricted-imports` in `eslint.config.mjs`). Today there is one
 * back end, {@link NativeViewSurface} (`engine: 'view'`), and the seam changes
 * no behaviour. The `<webview>` back end (`engine: 'webview'`) lands with the
 * attach gate (plan S4) and the page host (plan A3).
 */
import type { WebContents } from 'electron'
import type { DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { PageMode, PagePlacement, PagePush, PlacementFit } from '../page/widthPresetLayout'

/** Which engine draws a browser page: today's native view, or `<webview>` on Erfana's own Electron build. */
export type BrowserEngine = 'view' | 'webview'

/** What a surface tells its tab. */
export interface SurfaceEvents {
  /** The page went into (true) or out of (false) its window. */
  readonly onShown: (shown: boolean) => void
  /** A shown page's top edge moved (a row above it appeared or went) – the click guard (025-FR-047). */
  readonly onPageMoved: () => void
  /** The placed page's fit changed (the device scale, the width-only shrink, or `null`). Called only on a change. */
  readonly onPlacement: (fit: PlacementFit | null) => void
}

export interface BrowserSurface {
  readonly engine: BrowserEngine
  /** The page's `webContents`. */
  readonly contents: WebContents
  /**
   * Place or hide the page from the renderer's `bounds` push. A push older
   * than the last applied one is dropped. Returns whether the page is shown
   * after it, or `null` when it was dropped.
   */
  push(push: PagePush, seq: number, visible: boolean): boolean | null
  /** Whether the page is in its window now. */
  isAttached(): boolean
  /** Where the page is placed now (window DIP), or `null` while it is out. */
  placement(): PagePlacement | null
  /** The window's own zoom (View > Zoom), on the `<webview>` host only: what turns a placement (DIP) into window CSS px. */
  windowZoom?(): number
  /** Told on every change of {@link placement}; returns what stops it. */
  watchPlacement(listener: () => void): () => void
  /** Keep the page out of its window until the returned release is called (holds stack). */
  holdOut(): () => void
  /** Re-place the page for a page mode at once, from the last push. */
  setMode(mode: PageMode): void
  /** The scale the page is placed for: below 1 while fitted, 1 otherwise. */
  readonly placedScale: number
  readonly currentFit: PlacementFit | null
  /** The device the page is placed at now; `null` while it is out or not in device mode. */
  readonly placedDevice: DeviceProfileId | null
  /** Take the page out of its window for good (the tab closed). */
  detach(): void
}

/**
 * Builds a tab's surface; the tab passes the listeners it needs. It must not call
 * any of `events` before it returns: the tab builds the surface first and wires the
 * parts those listeners reach (CDP, focus, device mode) after it.
 */
export type SurfaceFactory = (events: SurfaceEvents) => BrowserSurface
