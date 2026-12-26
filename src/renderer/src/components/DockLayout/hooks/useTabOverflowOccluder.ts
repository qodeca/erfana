// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Hides a live page while the list of tabs that do not fit is open.
 *
 * Dockview draws that list itself, as a DOM popover below the tab strip – right
 * over the page area. An HTML preview is a native view, which paints above all
 * DOM, so the list opened under the page and could not be used. Dockview has no
 * event for it, so this watches the one element the list is put into.
 *
 * @module DockLayout/hooks/useTabOverflowOccluder
 */
import { useEffect, useState } from 'react'
import { useOccluder } from '../../../hooks/useOccluder'

/** Dockview's anchor for its popovers: it has children only while one is open. */
export const DOCKVIEW_POPOVER_ANCHOR = '.dv-popover-anchor'

/**
 * Register a `menu` occluder while dockview's tab list is open.
 *
 * @param areaRef - The element dockview is rendered in
 */
export function useTabOverflowOccluder(areaRef: React.RefObject<HTMLElement>): void {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    // Dockview makes its anchor in its own effect; a child's effects run first, so it is here.
    const anchor = areaRef.current?.querySelector(DOCKVIEW_POPOVER_ANCHOR)
    if (!anchor) return undefined
    const observer = new MutationObserver(() => setOpen(anchor.childElementCount > 0))
    observer.observe(anchor, { childList: true })
    return () => {
      observer.disconnect()
      setOpen(false)
    }
  }, [areaRef])

  useOccluder('menu', open)
}
