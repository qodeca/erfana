// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which menus this window has open in its menu layer (#530 plan slice 12,
 * design D14), so focus handlers can tell the layer taking the keys from the
 * user leaving.
 *
 * A layer menu is its own `webContents`: when it takes keyboard focus – as it
 * opens, or again after an item's action kept it open (a send in progress, a
 * refused send) – the main window's focused element blurs with no
 * `relatedTarget`, exactly as when the window itself loses focus. That blur is
 * focus moving to a surface the window opened, not focus leaving it. A real
 * leave while a layer menu is open is the layer's to report: a press elsewhere
 * or on a page (`outside`) and the window losing focus (`blur`) close the menu
 * through its `onClose`.
 *
 * Marked from the open request – before main focuses the view – and cleared
 * when the menu is closed, dismissed or handed back to the DOM host
 * (`LayerMenuHost.tsx`).
 */

const open = new Set<string>()

/** The layer menu `surfaceId` is open (`true`) or gone (`false`). */
export function markLayerMenu(surfaceId: string, isOpen: boolean): void {
  if (isOpen) open.add(surfaceId)
  else open.delete(surfaceId)
}

/** Whether this window has a menu open in its menu layer. */
export function layerMenuOpen(): boolean {
  return open.size > 0
}

/**
 * Whether a blur whose focus went to `next` is the menu layer taking the keys:
 * focus left this document for no element of it while a layer menu is open.
 * Focus that only dropped to the body – its element was removed – leaves the
 * document focused, and is not the layer's.
 *
 * @param next - The blur's `relatedTarget`
 */
export function blurIntoMenuLayer(next: EventTarget | null): boolean {
  return next === null && layerMenuOpen() && !document.hasFocus()
}

/** Test seam: forget every open menu. */
export function resetLayerMenusForTests(): void {
  open.clear()
}
