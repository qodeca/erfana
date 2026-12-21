// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where a browser tab's page view goes for its page mode (spec 025,
 * 025-FR-012; ADR 0011 decision 6; issue #497, owner decision "shrink to
 * fit" 2026-11-25; #499 plan § 1.7).
 *
 * The renderer pushes two rectangles in its own CSS px (`browser-tab:bounds`):
 * `clip`, the page area of the panel, and `bounds`, the page view. Main owns
 * the size. The page mode (`PageDeviceMode` decides it) is one of:
 *
 * - **`full`** – the view is exactly the page area.
 * - **`{ device }`** – Phone or Tablet in Chrome's device mode (#499): the
 *   view is the device's size times `s = min(1, area w ÷ device w, area h ÷
 *   device h)`, Chrome's "Fit to window", centred on both axes. Each side is
 *   rounded down, and the scale sent is the smaller of the two drawn ratios,
 *   so the drawn page is never larger than its view. Below
 *   {@link MIN_FIT_SCALE} (checked on that sent scale, QG-4b X7) the view is
 *   hidden instead.
 * - **`{ width }`** – the width-only fallback (`desktop-fit`, #497): in an
 *   area at least that wide the view is `width` DIP centred; in a narrower
 *   one it fills the area with the page emulated at `width` and drawn
 *   shrunk to fit (`pageFitEmulation.ts`).
 *
 * The view's top and bottom are `bounds`' own, cut to the page area; its
 * left and width never leave the area either, so no page pixel can be drawn
 * outside the panel – on macOS a parent `View` does not clip a wider child
 * (#497), so nothing may rely on it. `bounds.x` and `bounds.width` are not
 * read: there is no horizontal scroll. The page area itself is clamped to
 * the window's content (the preview's `clampAndZoomBounds`).
 */
import type { DeviceProfile } from '../../../../shared/browser/deviceProfiles'
import { MIN_FIT_SCALE } from '../cdp/cdpPinned'
import { clampAndZoomBounds, type RectLike } from '../../preview/previewBoundsClamp'

/** The renderer's push: the page view and the page area, in the window's CSS px. */
export interface PagePush {
  readonly bounds: RectLike
  readonly clip: RectLike
}

/** How the page is sized: the panel's width, a device (#499), or a width only (the fallback, #497). */
export type PageMode = 'full' | { readonly device: DeviceProfile } | { readonly width: number }

/**
 * The width-only shrink to fit (#497): the page is emulated at `width` ×
 * `height` DIP and drawn at `scale` (below 1), so it fills the view.
 */
export interface PageFit {
  readonly width: number
  readonly height: number
  readonly scale: number
}

/** How the placed page is drawn: at a device scale (sent with the device metrics), or width only. */
export type PlacementFit = ({ readonly kind: 'device' } & Pick<PageFit, 'scale'>) | ({ readonly kind: 'width' } & PageFit)

/** Where the page area parent and the page view go, in DIP. */
export interface PagePlacement {
  /** The page area parent: the page area, relative to the window's content view. */
  readonly clip: RectLike
  /** The page view, relative to the window's content view; always inside {@link clip}. */
  readonly view: RectLike
  /** The page view, relative to the page area parent. */
  readonly viewInClip: RectLike
  /** The device scale (always, in device mode) or the width-only shrink, or `null` when drawn at its own size. */
  readonly fit: PlacementFit | null
}

/** Rounding slack for a side that is a whole number of DIP in exact arithmetic (300 / 768 × 768). */
const FLOOR_EPSILON = 1e-9

/** Two modes are the same when they place a page the same way. */
export function samePageMode(a: PageMode, b: PageMode): boolean {
  if (a === 'full' || b === 'full') return a === b
  if ('device' in a) return 'device' in b && a.device.id === b.device.id
  return 'width' in b && a.width === b.width
}

/** Two fits are the same when they draw the page the same way (shared by both surfaces). */
export function sameFit(a: PlacementFit | null, b: PlacementFit | null): boolean {
  if (a === null || b === null) return a === b
  if (a.kind !== b.kind || a.scale !== b.scale) return false
  return a.kind === 'device' || (b.kind === 'width' && a.width === b.width && a.height === b.height)
}

/**
 * The placement of the page view for `mode`, or `null` when the page area,
 * the view's height or the device scale clamps to nothing (the view is
 * hidden then).
 *
 * @param content - the window's content size in DIP
 * @param hostZoom - Erfana's own zoom factor (the renderer's CSS px → DIP)
 */
export function placePageView(push: PagePush, mode: PageMode, content: { width: number; height: number }, hostZoom: number): PagePlacement | null {
  const zoom = Number.isFinite(hostZoom) && hostZoom > 0 ? hostZoom : 1
  const area = clampAndZoomBounds(push.clip, content, zoom)
  if (area === null) return null
  const top = Math.max(Math.round(push.bounds.y * zoom), area.y)
  const bottom = Math.min(Math.round((push.bounds.y + push.bounds.height) * zoom), area.y + area.height)
  if (bottom <= top) return null
  const avail = { x: area.x, y: top, width: area.width, height: bottom - top }
  const placed = mode === 'full' ? { view: avail, fit: null } : 'device' in mode ? deviceFit(avail, mode.device) : widthFit(avail, mode.width)
  if (placed === null) return null
  const { view } = placed
  return { clip: area, view, viewInClip: { ...view, x: view.x - area.x, y: view.y - area.y }, fit: placed.fit }
}

/** The device's view, fitted and centred in `avail`; `null` below {@link MIN_FIT_SCALE}. */
function deviceFit(avail: RectLike, device: DeviceProfile): { view: RectLike; fit: PlacementFit } | null {
  const s = Math.min(1, avail.width / device.width, avail.height / device.height)
  const width = Math.floor(device.width * s + FLOOR_EPSILON)
  const height = Math.floor(device.height * s + FLOOR_EPSILON)
  if (width < 1 || height < 1) return null
  const scale = Math.min(width / device.width, height / device.height)
  if (scale < MIN_FIT_SCALE) return null
  const view = {
    x: avail.x + Math.floor((avail.width - width) / 2),
    y: avail.y + Math.floor((avail.height - height) / 2),
    width,
    height
  }
  return { view, fit: { kind: 'device', scale } }
}

/** The width-only fallback (#497): `width` DIP centred, or the whole area with the page shrunk to fit. */
function widthFit(avail: RectLike, presetWidth: number): { view: RectLike; fit: PlacementFit | null } {
  if (presetWidth <= avail.width) {
    return { view: { ...avail, x: avail.x + Math.floor((avail.width - presetWidth) / 2), width: presetWidth }, fit: null }
  }
  const scale = avail.width / presetWidth
  return { view: avail, fit: { kind: 'width', width: presetWidth, height: Math.max(1, Math.round(avail.height / scale)), scale } }
}
