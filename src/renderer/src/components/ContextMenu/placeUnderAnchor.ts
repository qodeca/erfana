// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Placement of a {@link ContextMenu} drawn in the DOM: opened from a menu
 * button (#451, the toolbar's "More actions"), under the button, its
 * inline-end edge on the button's (Toolbar overflow card, rule 8) – or, for a
 * dropdown, its start edge on the button's (#530 design § Toolbars); opened at
 * a point (a right-click), just right of and below it.
 *
 * The rect comes from `shared/menuLayer/menuPlacement.ts`, the one placement
 * the menu layer uses too (#530 slice 12), so both hosts put a menu on the
 * same pixels.
 *
 * @module components/ContextMenu/placeUnderAnchor
 */
import { placeMenu, type PlacementAnchor, type PlacementRect } from '../../../../shared/menuLayer/menuPlacement'

/** Which edge of the menu lines up with the same edge of its menu button. */
export type AnchorAlign = 'start' | 'end'

/** The window's inner size now. */
function viewport(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight }
}

/** The anchor of a menu button, as the placement reads it. */
export function anchorOfElement(anchor: HTMLElement, align: AnchorAlign = 'end'): PlacementAnchor {
  const { left, top, width, height } = anchor.getBoundingClientRect()
  return { kind: 'rect', rect: { left, top, width, height }, align }
}

/**
 * Where `menu` goes for `anchor`, measured at its real size now.
 *
 * @param menu - The menu element, already rendered
 * @param anchor - A point or a menu button's rect
 * @returns The rect, viewport-relative CSS px
 */
export function placedRect(menu: HTMLElement, anchor: PlacementAnchor): PlacementRect {
  const { width, height } = menu.getBoundingClientRect()
  return placeMenu(anchor, { width, height }, viewport())
}

function show(menu: HTMLElement, rect: PlacementRect): void {
  menu.style.left = `${rect.left}px`
  menu.style.top = `${rect.top}px`
  menu.style.opacity = '1'
}

/**
 * Place a menu under its menu button, the `align` edge on the button's (the
 * inline end by default); flip it to open toward the window's interior when
 * that would leave the window, and above the button when there is no room
 * below. Then show it.
 *
 * @param menu - The menu element, already rendered (measured at its real size)
 * @param anchor - The menu button
 * @param align - `end` (a "More actions" button) or `start` (a dropdown)
 */
export function placeUnderAnchor(menu: HTMLElement, anchor: HTMLElement, align: AnchorAlign = 'end'): void {
  show(menu, placedRect(menu, anchorOfElement(anchor, align)))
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
  show(menu, placedRect(menu, { kind: 'point', x, y }))
}
