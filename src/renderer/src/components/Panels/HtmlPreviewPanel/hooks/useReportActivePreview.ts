// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * useReportActivePreview hook – tells main when this preview tab becomes the
 * window's active tab, and when it stops being it.
 *
 * View > Reload is main's, and main sees only a page that is drawn. A page that
 * failed or hangs is hidden, and a tab with "Run HTML files" off has no page:
 * without this report the menu reloaded Erfana's window and closed the project.
 *
 * @module useReportActivePreview
 */
import { useEffect } from 'react'
import { DOCKVIEW_PANEL_ACTIVE, useDockviewValue, type DockviewActiveSource } from '../../../../hooks/useDockviewValue'
import { previewGateway } from '../../../../services/previewGateway'

/**
 * @param api - The panel's dockview api; without one nothing is reported
 * @param panelId - The preview panel id main knows the tab by
 */
export function useReportActivePreview(api: DockviewActiveSource | undefined, panelId: string): void {
  const isActive = useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)
  useEffect(() => {
    if (!isActive) return undefined
    previewGateway.reportActiveTab({ panelId, active: true })
    return () => previewGateway.reportActiveTab({ panelId, active: false })
  }, [isActive, panelId])
}
