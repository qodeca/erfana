// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The surface that answers a selection in the browser (#509; spec 025,
 * 025-FR-030, 025-FR-031): the Select menu while the capture is held, or the
 * prompt dialog once an action needs input. Drawn inside the page area over
 * the still image (ADR 0011); the menu itself paints in the portal root.
 *
 * Where the menu opens (plan D12): a pointer confirm opens it at the press
 * point – main's view DIP plus the page view's real bounds (`pageOrigin`), so
 * it maps at Phone and Tablet scale too; a key confirm opens it at the
 * outline's lower-left corner on the still image (`anchorOnStill`).
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { StillBitmap } from '../../../stores/useBrowserStillStore'
import type { HeldCapture } from '../../../stores/useBrowserPickStore'
import { anchorOnStill } from './pickPanel.logic'
import { pageViewPointInWindow } from './browserMenus.logic'
import { SelectMenu } from './SelectMenu'
import { SelectPromptDialog } from './SelectPromptDialog'
import type { BrowserPick } from './useBrowserPick'

/** ContextMenu opens this far right of and below its anchor point. */
const MENU_OFFSET_PX = 8

/** Props for {@link PickSurface}. */
export interface PickSurfaceProps {
  readonly pick: BrowserPick
  readonly image: StillBitmap | null
  /** How large the page is drawn, in percent: its zoom times the shrink-to-fit scale (`drawnPercent`). */
  readonly zoomPercent: number
  /** Where the page area sits in the window; a pointer confirm's point is relative to the page view centred in it. */
  readonly pageOrigin: () => { readonly left: number; readonly top: number } | null
  /** The editor tab shows: the dialog renders only then (plan D9). */
  readonly visible: boolean
  /** Tab out of the dialog: focus the tab's toolbar (design UX-02). */
  readonly onDialogTabOut?: () => void
}

/**
 * The menu's anchor in window px, before ContextMenu's offset.
 *
 * @param capture - The held capture
 * @param area - The page area the still image fills
 * @param pageWidth - The still image's width in the area's CSS px
 * @param zoomPercent - How large the page is drawn
 * @param origin - The page area's window position (the view's at full width)
 * @returns The point
 */
export function menuAnchor(
  capture: Pick<HeldCapture, 'pickPoint' | 'summary'>,
  area: DOMRect,
  pageWidth: number,
  zoomPercent: number,
  origin: { readonly left: number; readonly top: number } | null
): { x: number; y: number } {
  if (capture.pickPoint !== null) {
    const base = origin ?? { left: area.left, top: area.top }
    return pageViewPointInWindow(capture.pickPoint, { left: base.left, top: base.top, width: area.width }, pageWidth)
  }
  const box = anchorOnStill(capture.summary.box, zoomPercent, pageWidth, { width: area.width, height: area.height })
  return { x: area.left + box.x, y: area.top + box.y + box.height }
}

/**
 * Renders the open surface, or nothing.
 *
 * @param props - {@link PickSurfaceProps}
 * @returns The menu or the dialog
 */
export function PickSurface({ pick, image, zoomPercent, pageOrigin, visible, onDialogTabOut }: PickSurfaceProps): JSX.Element | null {
  const probeRef = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ captureId: string; x: number; y: number } | null>(null)
  const capture = pick.tab.capture
  const menu = pick.surface === 'menu' && capture !== null

  // Measured before the first paint, so the unplaced menu is never seen.
  useLayoutEffect(() => {
    const area = probeRef.current?.parentElement
    if (!menu || capture === null || area === null || area === undefined) return
    const rect = area.getBoundingClientRect()
    const ratio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
    const pageWidth = image === null ? rect.width : image.width / ratio
    const point = menuAnchor(capture, rect, pageWidth, zoomPercent, pageOrigin())
    setAt({ captureId: capture.captureId, x: point.x - MENU_OFFSET_PX, y: point.y - MENU_OFFSET_PX })
  }, [menu, capture, image, zoomPercent, pageOrigin])

  if (capture === null || pick.surface === 'none') return null
  if (pick.surface === 'dialog' && pick.dialogAction !== null) {
    return (
      <SelectPromptDialog
        action={pick.dialogAction}
        summary={capture.summary}
        text={pick.draft}
        onText={pick.setDraft}
        busy={pick.busy !== null}
        banner={pick.banner}
        bannerAnswer={pick.bannerAnswer}
        afterNavigation={capture.afterNavigation}
        visible={visible}
        onSend={() => pick.send(pick.dialogAction ?? 'prompt')}
        onCancel={() => pick.close('cancel')}
        onBannerAction={pick.bannerAction}
        onTabOut={onDialogTabOut}
      />
    )
  }
  return (
    <>
      <span ref={probeRef} className="erf-brw-select-probe" aria-hidden="true" />
      {at !== null && at.captureId === capture.captureId && (
        <SelectMenu
          summary={capture.summary}
          busy={pick.busy}
          x={at.x}
          y={at.y}
          onChoose={pick.choose}
          onClose={() => pick.close('esc')}
        />
      )}
    </>
  )
}
