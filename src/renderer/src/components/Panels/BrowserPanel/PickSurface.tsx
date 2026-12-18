// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The surface that answers a selection in the browser (#509; spec 025,
 * 025-FR-030, 025-FR-031): the Select menu while the capture is held, or the
 * prompt dialog once an action needs input – the one modal prompt dialog
 * every tab uses (#530 slice 6: `PromptDialog`, centred, scrim, focus trap),
 * with a context box that crops the capture's own image (QG M9), names the
 * element and the terminal Send goes to. The menu and the dialog paint in
 * the portal root.
 *
 * Where the menu opens (plan D12): a pointer confirm opens it at the press
 * point – main's view DIP plus the page view's real bounds (`pageOrigin`), so
 * it maps at Phone and Tablet scale too; a key confirm opens it at the
 * outline's lower-left corner on the still image (`anchorOnStill`).
 *
 * Add comment (#530 slice 13) leads the menu on a project HTML page, as main
 * decided at the confirm (`summary.comment`): absent – no item; greyed out
 * with no reason line when the element is not in the file as saved; enabled –
 * the shared comment window (`BrowserCommentDialog`).
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { StillBitmap } from '../../../stores/useBrowserStillStore'
import type { AfterNavigation, HeldCapture, PickSummary } from '../../../stores/useBrowserPickStore'
import { anchorOnStill } from './pickPanel.logic'
import { pageViewPointInWindow } from './browserMenus.logic'
import { SelectMenu, selectMenuActions, selectionName } from './SelectMenu'
import { PromptDialog } from '../../Dialog/PromptDialog'
import { promptDialogWords } from '../../Dialog/dialogWords'
import { contextPicture } from './contextPicture'
import { NOTE_TEXT } from './pickRow.logic'
import type { SendAction } from './browserSend'
import { browserDraftKey, type BrowserPick } from './useBrowserPick'
import { DIALOG_BASE_ZINDEX } from '../../Dialog/dialogLayer'
import type { SelectMenuComment } from '../../Comments/overlay/selectMenuItems'
import { BrowserCommentDialog } from './BrowserCommentDialog'

/** ContextMenu opens this far right of and below its anchor point. */
const MENU_OFFSET_PX = 8


/** The note after a reload under the open dialog: the capture still sends (025-FR-053, plan D32). */
export const PAGE_RELOADED_NOTE = 'The page reloaded – the capture shows the page as you selected it'

/**
 * The page's name for the context box: the last part of its address's path, else its host.
 *
 * @param url - The committed address, or `null`
 * @returns e.g. "styled.html", "example.com", or `''`
 */
export function pageNameOf(url: string | null | undefined): string {
  if (url === null || url === undefined || url === '') return ''
  try {
    const parsed = new URL(url)
    const last = parsed.pathname.split('/').filter(part => part !== '').at(-1)
    return last === undefined ? parsed.host : decodeURIComponent(last)
  } catch {
    return ''
  }
}

/**
 * The menu's comment item for a held capture's summary.
 *
 * @param comment - Main's comment item, absent on a page that is no project file
 * @param open - Opens the comment window
 */
export function menuCommentOf(comment: PickSummary['comment'], open: () => void): SelectMenuComment {
  if (comment === undefined) return null
  return comment.state === 'enabled' ? { state: 'enabled', open } : { state: 'unavailable' }
}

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
  /** The page's address, for the context box's place line. */
  readonly pageUrl?: string | null
}

/**
 * The page view's drawn width in the area's CSS px: the still image's that is up, else the capture's own (the same
 * bitmap the still path shows – with the menu layer no still is put up, #530 D14), else the whole area. At Phone or
 * Tablet the view is narrower than the area and centred in it, so the menu's point moves by half the room left
 * beside it (plan D12); taking the area's width there put the menu that far left of the click.
 *
 * @param image - The still image over the page, or `null`
 * @param captureStill - The held capture's own still image
 * @param areaWidth - The page area's width
 * @param ratio - The window's device pixel ratio
 */
export function drawnPageWidth(
  image: Pick<StillBitmap, 'width'> | null,
  captureStill: Pick<StillBitmap, 'width'>,
  areaWidth: number,
  ratio: number
): number {
  const drawn = image ?? captureStill
  return drawn.width > 0 ? drawn.width / ratio : areaWidth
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
export function PickSurface({ pick, image, zoomPercent, pageOrigin, visible, pageUrl }: PickSurfaceProps): JSX.Element | null {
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
    const pageWidth = drawnPageWidth(image, capture.still, rect.width, ratio)
    const point = menuAnchor(capture, rect, pageWidth, zoomPercent, pageOrigin())
    setAt({ captureId: capture.captureId, x: point.x - MENU_OFFSET_PX, y: point.y - MENU_OFFSET_PX })
  }, [menu, capture, image, zoomPercent, pageOrigin])

  if (capture === null || pick.surface === 'none') return null
  if (pick.surface === 'dialog' && pick.commentOpen) {
    const item = capture.summary.comment
    if (!visible || item?.state !== 'enabled') return null
    return <BrowserCommentDialog pick={pick} capture={capture} item={item} zoomPercent={zoomPercent} />
  }
  if (pick.surface === 'dialog' && pick.dialogAction !== null) {
    if (!visible) return null
    return <SelectDialog pick={pick} capture={capture} action={pick.dialogAction} zoomPercent={zoomPercent} pageUrl={pageUrl ?? null} />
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
          // The layer's 'outside' and 'blur' are focus that went elsewhere or a press on the page: told apart on close.
          onClose={(reason) => pick.close(reason === 'outside' || reason === 'blur' ? 'clickOutside' : 'esc')}
          comment={menuCommentOf(capture.summary.comment, pick.openComment)}
        />
      )}
    </>
  )
}

/** Props for {@link SelectDialog}. */
interface SelectDialogProps {
  readonly pick: BrowserPick
  readonly capture: HeldCapture
  readonly action: SendAction
  readonly zoomPercent: number
  readonly pageUrl: string | null
}

/**
 * The browser's prompt dialog: the shared modal `PromptDialog` with the
 * action's words and icon, the context box and the per-element draft. Send is
 * run by the dialog, so a refusal stays in it (#dialog-send-error).
 */
function SelectDialog({ pick, capture, action, zoomPercent, pageUrl }: SelectDialogProps): JSX.Element {
  const { summary, still, captureId } = capture
  const template = selectMenuActions().find(entry => entry.action === action)
  const words = promptDialogWords({ label: template?.label ?? action, icon: template?.icon ?? 'square-terminal' })
  // Cropped once per capture and box: the capture's own image does not change while it is held.
  const { box } = summary
  const picture = useMemo(() => {
    const ratio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
    return contextPicture(still, box, (zoomPercent / 100) * ratio, ratio)
  }, [still, box, zoomPercent])
  const page = pageNameOf(pageUrl)
  return (
    <PromptDialog
      config={{
        id: `browser-select-${captureId}`,
        title: words.title,
        icon: words.icon,
        message: '',
        inputLabel: words.fieldLabel,
        minLength: 1,
        submitLabel: words.submitLabel,
        hint: words.hint,
        emptyError: words.emptyError,
        context: { picture, name: summary.selection === undefined ? summary.name : selectionName(summary.selection), place: page === '' ? summary.size : `${summary.size} · ${page}`, sendsToTerminal: true },
        ...(pick.tabId === null ? {} : { draftKey: browserDraftKey(pick.tabId, summary, action) }),
        send: text => pick.sendFromDialog(action, text)
      }}
      zIndex={DIALOG_BASE_ZINDEX}
      onSubmit={() => undefined}
      onCancel={() => pick.close('cancel')}
      above={capture.afterNavigation === null ? undefined : <NavigationNote kind={capture.afterNavigation} />}
    />
  )
}

/** The page reloaded (the capture still sends) or moved elsewhere (Send answers "select again"), plan D32. */
function NavigationNote({ kind }: { readonly kind: NonNullable<AfterNavigation> }): JSX.Element {
  const elsewhere = kind === 'elsewhere'
  return (
    <p className={`erf-brw-banner erf-brw-banner--${elsewhere ? 'error' : 'info'}`} role={elsewhere ? 'alert' : 'status'}>
      <span className="erf-brw-banner__text">{elsewhere ? NOTE_TEXT.pageChanged : PAGE_RELOADED_NOTE}</span>
    </p>
  )
}
