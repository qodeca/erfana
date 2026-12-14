// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Placement of a {@link ContextMenu}: opened from a menu button (#451, the
 * toolbar's "More actions"), under the button, its inline-end edge on the
 * button's (Toolbar overflow card, rule 8); opened at a point (a right-click),
 * just right of and below it.
 *
 * @module components/ContextMenu/placeUnderAnchor
 */

/** Distance kept from the window's edges, in px. */
const EDGE_MARGIN_PX = 8
/** Gap between a menu button and the menu it opens, in px (--space-1). */
const ANCHOR_GAP_PX = 2
/** Offset from a pointer anchor, so the cursor does not cover the menu, in px. */
const POINT_OFFSET_PX = 8

/**
 * Place a menu under its menu button, inline-end edge on the button's; flip it
 * to open toward the window's interior when that would leave the window, and
 * above the button when there is no room below. Then show it.
 *
 * @param menu - The menu element, already rendered (measured at its real size)
 * @param anchor - The menu button
 */
export function placeUnderAnchor(menu: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect()
  const { width, height } = menu.getBoundingClientRect()
  let left = rect.right - width
  if (left < EDGE_MARGIN_PX) left = rect.left
  let top = rect.bottom + ANCHOR_GAP_PX
  if (top + height > window.innerHeight - EDGE_MARGIN_PX) top = rect.top - ANCHOR_GAP_PX - height
  left = Math.max(EDGE_MARGIN_PX, Math.min(left, window.innerWidth - width - EDGE_MARGIN_PX))
  top = Math.max(EDGE_MARGIN_PX, top)
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
  menu.style.opacity = '1'
}

/**
 * Place a menu just right of and below a point (a right-click); pull it back
 * inside the window when it would leave it on the right or at the bottom, and
 * never past the top or left edge. Then show it.
 *
 * @param menu - The menu element, already rendered (measured at its real size)
 * @param x - Anchor x in viewport pixels
 * @param y - Anchor y in viewport pixels
 */
export function placeAtPoint(menu: HTMLElement, x: number, y: number): void {
  const { width, height } = menu.getBoundingClientRect()
  let left = x + POINT_OFFSET_PX
  let top = y + POINT_OFFSET_PX
  if (left + width > window.innerWidth) left = window.innerWidth - width - EDGE_MARGIN_PX
  if (top + height > window.innerHeight) top = window.innerHeight - height - EDGE_MARGIN_PX
  left = Math.max(EDGE_MARGIN_PX, left)
  top = Math.max(EDGE_MARGIN_PX, top)
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
  menu.style.opacity = '1'
}
