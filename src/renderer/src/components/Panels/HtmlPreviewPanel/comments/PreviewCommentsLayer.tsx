// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments – what one tab draws over its frozen page: the
 * element menu, the comment window, and the always-mounted live regions
 * (docs/designs/comments/html-preview-comments.md §10.3, §10.4, §10.8; R-001, R-002,
 * R-013).
 *
 * The menu is the shared `ContextMenu` – its `useOccluder('menu', true)`
 * swaps the native page for a still while it is open.
 *
 * In Select mode (#509 S8c, D17; #530 slice 5) the menu is the Select menu,
 * built by the one builder every tab uses (`selectMenuItems.ts`): "Open thread"
 * first after a click on commented words (M33), "Add comment" – on the
 * selected words when there are any – a separator, then the `html-preview`
 * prompts Explain, Ask, Change, Prompt ({@link htmlPreviewPromptItems}). When
 * no comment can be saved for the picked element (main minted no draft – a
 * script-made element that is not in the file, a kind that takes none – or
 * comments are unavailable for the page) Add comment stays, greyed out, with
 * no reason line (owner, 2026-12-14). A chosen item leaves focus alone; the
 * prompt's own end hands native focus back to the page (`onReturnToPage`, F9).
 *
 * Outside Select mode a right-click shows only the basic menu (#530 A6): Copy,
 * with its ⌘C / Ctrl+C hint, disabled when no text is selected. Choosing it
 * returns focus to the page, as a dismissal does. The window is
 * {@link CommentWindow}.
 *
 * The tab's one polite region (#530 "Announcements") is mounted for the tab's
 * whole life and empty until it speaks: a region created together with its
 * text is not announced. It says mode changes, the picker, "Comment saved to
 * {file}.", sends and errors.
 *
 * @module HtmlPreviewPanel/comments/PreviewCommentsLayer
 */
import { useRef } from 'react'
import { useOptionalDialog } from '../../../Dialog/DialogContext'
import { htmlPreviewPromptItems } from './htmlPreviewPromptItems'
import type { AnchorSelection } from '../../../../../../shared/comments/anchorSel'
import { HTML_WORDS } from '../../../Comments/commentCopyWords'
import { hostMenuLabel } from '../../../Comments/overlay/hostMenu'
import { promptMenuItems, selectMenuItems, type SelectMenuComment } from '../../../Comments/overlay/selectMenuItems'
import type { ContextMenuItem } from '../../../ContextMenu/ContextMenu'
import { BASIC_PREVIEW_MENU_LABEL, basicPreviewMenuItems } from '../../../ContextMenu/basicPreviewMenu'
import type { DraftScope } from './previewCommentRequests'
import type {
  CommentSaveRequest,
  CommentSaveResult,
  CommentUnavailableReason
} from '../../../../../../shared/ipc/preview-comment-schema'
import type { CommentIdentitySettings } from '../../../../../../shared/ipc/global-settings-schema'
import type { CommentListState } from '../../../../stores/usePreviewCommentStore'
import { ContextMenu } from '../../../ContextMenu/ContextMenu'
import type { IdentityFormData } from '../../../Comments/commentSchemas'
import { CommentWindow } from '../../../Comments/CommentWindow'
import type { CommentWindowRequest, ElementDraft } from '../../../Comments/commentWindowTypes'


/** Props for {@link PreviewCommentsLayer}. */
export interface PreviewCommentsLayerProps {
  readonly menu: ElementDraft | null
  /** Select mode is on: the menu is the Select menu; off, it is the basic menu (default on). */
  readonly mode?: boolean
  /** Why comments are unavailable for the page (M-10): Add comment is greyed out. */
  readonly unavailable?: CommentUnavailableReason | null
  readonly request: CommentWindowRequest | null
  readonly list: CommentListState
  readonly identity: CommentIdentitySettings | null
  readonly notVisible: readonly string[]
  /** The tab's one polite region's text (#530). */
  readonly polite: string
  /** `chosen`: an item ran (focus goes on with it); else focus returns to the page. */
  readonly onMenuClose: (chosen: boolean) => void
  /** The basic menu's Copy ran: copy the page's selected text (#463). Absent: the item is disabled. */
  readonly onCopySelection?: () => void
  /** An item ran: open the window on the selected words, or on the whole element (the default). */
  readonly onAddComment: (draft: ElementDraft, scope?: DraftScope) => void
  /** `returnFocus: false` when the caller moves focus itself ("Go to tab"). */
  readonly onCloseWindow: (returnFocus?: boolean) => void
  readonly onSaveIdentity: (identity: IdentityFormData) => Promise<boolean>
  /** Write; a new comment's chosen words ride along as `sel` (024-FR-004). */
  readonly onSave: (request: CommentSaveRequest, sel?: AnchorSelection) => Promise<CommentSaveResult>
  readonly onWritten: (request: CommentSaveRequest, file: string) => void
  readonly onRefresh: () => void
  readonly onPickAgain: () => void
  readonly onOpenInSource: (filePath: string, line: number) => void
  readonly onCopyRaw: (text: string) => void
  /** A step in the window reached this thread (C-13): show its element on the page. */
  readonly onReveal?: (threadKey: string) => void
  /** The panel's drawer `id`: the window's stepper steps within that drawer's filter (C-13). */
  readonly drawerId?: string
  /** Injected clock for the window's times (tests). */
  readonly now?: () => Date
  /** Select mode's prompts (#509): says "Sent {action} to {terminal}"; absent, the Select menu has no prompts. */
  readonly onPromptSent?: (text: string) => void
  /** A prompt's dialog opened (`true`) or closed: the label over the still follows it (#507 D20). */
  readonly onPromptDialog?: (open: boolean) => void
  /** A prompt ended – sent, cancelled or failed: native focus goes back to the page (F9). */
  readonly onReturnToPage?: () => void
  /** The Select menu's "Open thread" (M33). */
  readonly onOpenThreads?: (menu: ElementDraft) => void
}



/**
 * The Select menu's accessible name (#530, "HTML preview – accessible name: kind and name"): the page's
 * `Button “Dark mode”` when the pick carried it; the selection menu's name for words; else the kind noun.
 */
export function previewSelectMenuName(menu: ElementDraft, selection: boolean): string {
  if (!selection && menu.label !== undefined) return menu.label
  return hostMenuLabel({ tag: menu.target?.tag ?? '', words: HTML_WORDS, selection })
}

/** Main minted a draft for the pick: a comment can be saved on it. */
function savable(menu: ElementDraft, unavailable: CommentUnavailableReason | null): boolean {
  return unavailable === null && menu.draftToken !== undefined && menu.draftKey !== undefined && menu.target !== undefined
}

/**
 * The tab's comment layer.
 *
 * @param props - {@link PreviewCommentsLayerProps}
 * @returns The live regions, plus the menu or the window when open.
 */
export function PreviewCommentsLayer(props: PreviewCommentsLayerProps): React.JSX.Element {
  const { menu, request } = props
  const dialog = useOptionalDialog()
  const mode = props.mode ?? true
  // Set by the item's action, read by the close that ContextMenu runs right after it.
  const chosen = useRef(false)
  const closeMenu = (): void => {
    props.onMenuClose(chosen.current)
    chosen.current = false
  }
  // A chosen comment or prompt item: the menu's close leaves focus alone; the item's own end returns it (F9).
  const asChosen = (item: ContextMenuItem): ContextMenuItem => ({
    ...item,
    action: () => {
      chosen.current = true
      item.action()
    }
  })
  const selection = menu?.selection === true
  const selectItems = (picked: ElementDraft): ContextMenuItem[] => {
    const comment: SelectMenuComment = savable(picked, props.unavailable ?? null)
      ? { state: 'enabled', open: () => (selection ? props.onAddComment(picked, 'words') : props.onAddComment(picked)) }
      : { state: 'unavailable' }
    const openThread = picked.openThreadKeys !== undefined && props.onOpenThreads !== undefined ? () => props.onOpenThreads?.(picked) : undefined
    const prompts =
      props.onPromptSent === undefined
        ? []
        : promptMenuItems(
            htmlPreviewPromptItems({
              menu: picked,
              showPrompt: dialog?.showPrompt,
              announce: text => props.onPromptSent?.(text),
              onDialog: props.onPromptDialog,
              onDone: () => props.onReturnToPage?.()
            })
          )
    return selectMenuItems({ comment, ...(openThread === undefined ? {} : { openThread }), prompts }).map(item => (item.separator ? item : asChosen(item)))
  }
  // Outside Select mode: the basic menu (A6). Copy leaves `chosen` unset, so focus goes back to the page, where the selection is.
  const items: ContextMenuItem[] =
    menu === null
      ? []
      : mode
        ? selectItems(menu)
        : basicPreviewMenuItems({ copy: () => props.onCopySelection?.(), canCopy: selection && props.onCopySelection !== undefined })
  return (
    <>
      <div
        className="erf-band__announce"
        role="status"
        aria-live="polite"
        data-testid="comment-announce"
      >
        {props.polite}
      </div>
      {menu !== null && (
        <ContextMenu
          x={menu.point.x}
          y={menu.point.y}
          ariaLabel={mode ? previewSelectMenuName(menu, selection) : BASIC_PREVIEW_MENU_LABEL}
          containerTestId="comment-context-menu"
          onClose={closeMenu}
          items={items}
        />
      )}
      {request !== null && (
        <CommentWindow
          // A new request is a new window: no state carries over.
          key={
            request.kind === 'new'
              ? request.draftToken
              : `${request.fileKey}:${request.threadKeys.join(',')}:${request.blockKeys.join(',')}`
          }
          request={request}
          list={props.list}
          identity={props.identity}
          notVisible={props.notVisible}
          now={props.now}
          onClose={props.onCloseWindow}
          onSaveIdentity={props.onSaveIdentity}
          onSave={props.onSave}
          onWritten={props.onWritten}
          onRefresh={props.onRefresh}
          onPickAgain={props.onPickAgain}
          onOpenInSource={props.onOpenInSource}
          onCopyRaw={props.onCopyRaw}
          onReveal={props.onReveal}
          drawerId={props.drawerId}
        />
      )}
    </>
  )
}
