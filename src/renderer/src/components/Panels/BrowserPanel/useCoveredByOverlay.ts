// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether an open overlay – a menu, a dropdown, a toast – lies over an element's place now.
 *
 * For what main draws in a window of its own above Erfana's DOM (the Select mode label): it would paint over the
 * overlay, so it must give way.
 *
 * @module components/Panels/BrowserPanel/useCoveredByOverlay
 */
import { rectsOverlap } from '../../../services/nativeViews/nativeViewGeometry'
import { useOverlayOccluderStore } from '../../../stores/useOverlayOccluderStore'

/**
 * @param element - The element whose place is asked about; `null` is never covered
 * @returns `true` while an overlay with a known place overlaps it; one without a place (a dialog) is not counted
 */
export function useCoveredByOverlay(element: HTMLElement | null): boolean {
  return useOverlayOccluderStore((state) => {
    const overlays = element === null ? [] : state.occluderRects()
    if (element === null || overlays.length === 0) return false
    const place = element.getBoundingClientRect()
    return overlays.some((overlay) => rectsOverlap(overlay, place))
  })
}
