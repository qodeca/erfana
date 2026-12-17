// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Places a {@link ContextMenu} and registers the area it covers as a `menu`
 * occluder (item 66; #530 plan slice 3, UAT 6).
 *
 * The occluder carries the menu's measured rect, so the native-view guard
 * hides only the native views (browser page, HTML preview) the menu overlaps:
 * a menu that never reaches a page – the project tree's – leaves that page
 * live instead of blanking it, and one that crosses a page gets the page's
 * still picture under it. The menu is drawn at opacity 0 until placed, and
 * registers once placed; a measure with no area (not laid out) proves nothing
 * about where the menu is, so it covers the whole window (fail-closed). A menu
 * whose items change size while open (the tab menu recounts its tabs) is
 * measured again, so its occluder never trails a stale rect.
 *
 * @module components/ContextMenu/useMenuPlacement
 */
import { useEffect, useState, type RefObject } from 'react'
import { useOccluder } from '../../hooks/useOccluder'
import type { OccluderRect } from '../../stores/useOverlayOccluderStore'
import { placeAtPoint, placeUnderAnchor, type AnchorAlign } from './placeUnderAnchor'

/**
 * The menu's rect now, or `previous` when it has not moved – so an unchanged
 * re-measure does not re-render the menu or touch the occluder store.
 *
 * @param previous - The last published rect, or `null`
 * @param menu - The placed menu element
 * @returns The rect to publish
 */
function sameOrMeasured(previous: OccluderRect | null, menu: HTMLElement): OccluderRect {
  const { left, top, width, height } = menu.getBoundingClientRect()
  if (
    previous !== null &&
    previous.left === left &&
    previous.top === top &&
    previous.width === width &&
    previous.height === height
  ) {
    return previous
  }
  return { left, top, width, height }
}

/**
 * Place the menu under `anchorElement` (wins) or at `x`/`y`, kept inside the
 * window, and occlude what it covers for as long as it is placed.
 *
 * Must be called before the menu's focus effect, so the menu is in place (and
 * visible) when it takes focus.
 *
 * @param menuRef - The menu element
 * @param x - Pointer x in viewport px (a right-click)
 * @param y - Pointer y in viewport px
 * @param anchorElement - The menu button to open under
 * @param anchorAlign - Which edge lines up with the button's (`placeUnderAnchor`)
 */
export function useMenuPlacement(
  menuRef: RefObject<HTMLElement | null>,
  x: number | undefined,
  y: number | undefined,
  anchorElement: HTMLElement | undefined,
  anchorAlign: AnchorAlign = 'end'
): void {
  const [rect, setRect] = useState<OccluderRect | null>(null)
  const hasArea = rect !== null && rect.width > 0 && rect.height > 0
  useOccluder('menu', rect !== null, hasArea ? rect : undefined)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    if (anchorElement) placeUnderAnchor(menu, anchorElement, anchorAlign)
    else if (x !== undefined && y !== undefined) placeAtPoint(menu, x, y)
    else return
    const measure = (): void => setRect((previous) => sameOrMeasured(previous, menu))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(menu)
    return () => observer.disconnect()
  }, [menuRef, x, y, anchorElement, anchorAlign])
}
