// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * usePreviewOccluded hook (#530 QG-6 M2): whether an overlay covers THIS
 * panel's page, by the overlay guard's own per-panel rule
 * (`isPanelOccluded`, `nativeViewOcclusion.overlayCovers`).
 *
 * The panel used to read "any occluder anywhere", so a menu in another part
 * of the window greyed out its keyboard way in and drew its still picture
 * while the guard kept the page on screen. An occluder without a rect (a
 * dialog) still covers every page, and a page whose place is unknown counts
 * as covered (fail-closed), exactly as the guard decides.
 *
 * @module HtmlPreviewPanel/hooks/usePreviewOccluded
 */
import { useCallback, useSyncExternalStore } from 'react'
import { isPanelOccluded, subscribePanelOcclusion } from '../../../../services/preview/OverlayGuardService'

/**
 * Whether an overlay covers the page of `panelId`.
 *
 * @param panelId - The panel hosting the page
 * @returns `true` while the guard counts the page as occluded
 */
export function usePreviewOccluded(panelId: string): boolean {
  const read = useCallback(() => isPanelOccluded(panelId), [panelId])
  return useSyncExternalStore(subscribePanelOcclusion, read)
}
