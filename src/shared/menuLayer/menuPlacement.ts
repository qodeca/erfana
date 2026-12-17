// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where a menu goes (#530 plan slice 12 step 3; QG A3, M4): one pure function
 * for both hosts. The DOM host (`placeUnderAnchor.ts`) and main's menu layer
 * (`MenuLayerHost`) place a menu of a measured size with it, so a menu lands
 * on the same pixels whichever host draws it.
 *
 * - **Under a menu button** (`rect` anchor, #451): its `align` edge on the
 *   button's – the inline end by default (Toolbar overflow card, rule 8), the
 *   start for a dropdown (#530 § Toolbars); an `end` menu that would leave the
 *   window on the left opens from the button's left edge instead; above the
 *   button when there is no room below.
 * - **At a point** (a right-click): just right of and below it, pulled back
 *   inside the window on the right and at the bottom.
 * - Never past the window's top or left edge.
 *
 * All values are CSS px of the main window, viewport-relative.
 */

/** Distance kept from the window's edges, in px. */
export const EDGE_MARGIN_PX = 8
/** Gap between a menu button and the menu it opens, in px (--space-1). */
export const ANCHOR_GAP_PX = 2
/** Offset from a pointer anchor, so the cursor does not cover the menu, in px. */
export const POINT_OFFSET_PX = 8

/** A rectangle, viewport-relative. */
export interface PlacementRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Which edge of the menu lines up with the same edge of its menu button. */
export type PlacementAlign = 'start' | 'end'

/** Where the menu hangs. */
export type PlacementAnchor =
  | { readonly kind: 'point'; readonly x: number; readonly y: number }
  | { readonly kind: 'rect'; readonly rect: PlacementRect; readonly align: PlacementAlign }

/** A size. */
export interface PlacementSize {
  readonly width: number
  readonly height: number
}

/**
 * The menu's rectangle for its anchor, size and the window's size.
 *
 * @param anchor - A point or a menu button's rect
 * @param size - The menu's laid-out size
 * @param viewport - The window's inner size
 * @returns The rect to draw the menu at
 *
 * @example
 * ```ts
 * placeMenu({ kind: 'point', x: 100, y: 40 }, { width: 180, height: 120 }, { width: 1200, height: 800 })
 * // → { left: 108, top: 48, width: 180, height: 120 }
 * ```
 */
export function placeMenu(anchor: PlacementAnchor, size: PlacementSize, viewport: PlacementSize): PlacementRect {
  const { width, height } = size
  if (anchor.kind === 'rect') {
    const rect = anchor.rect
    let left = anchor.align === 'start' ? rect.left : rect.left + rect.width - width
    if (anchor.align === 'end' && left < EDGE_MARGIN_PX) left = rect.left
    let top = rect.top + rect.height + ANCHOR_GAP_PX
    if (top + height > viewport.height - EDGE_MARGIN_PX) top = rect.top - ANCHOR_GAP_PX - height
    left = Math.max(EDGE_MARGIN_PX, Math.min(left, viewport.width - width - EDGE_MARGIN_PX))
    top = Math.max(EDGE_MARGIN_PX, top)
    return { left, top, width, height }
  }
  let left = anchor.x + POINT_OFFSET_PX
  let top = anchor.y + POINT_OFFSET_PX
  if (left + width > viewport.width) left = viewport.width - width - EDGE_MARGIN_PX
  if (top + height > viewport.height) top = viewport.height - height - EDGE_MARGIN_PX
  return { left: Math.max(EDGE_MARGIN_PX, left), top: Math.max(EDGE_MARGIN_PX, top), width, height }
}

/**
 * A rect in CSS px as a whole-pixel rect in window DIP (`zoom` is the main
 * window's zoom factor): outward-rounded, so the menu is never clipped by a
 * fraction of a pixel.
 *
 * @param rect - CSS px, viewport-relative
 * @param zoom - The window's zoom factor (1 at 100 %)
 * @returns DIP bounds for `View.setBounds`
 */
export function toDipBounds(rect: PlacementRect, zoom: number): { x: number; y: number; width: number; height: number } {
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const x = Math.floor(rect.left * factor)
  const y = Math.floor(rect.top * factor)
  return {
    x,
    y,
    width: Math.max(0, Math.ceil((rect.left + rect.width) * factor) - x),
    height: Math.max(0, Math.ceil((rect.top + rect.height) * factor) - y)
  }
}
