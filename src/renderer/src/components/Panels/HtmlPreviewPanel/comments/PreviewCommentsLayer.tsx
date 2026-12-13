// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments – what one tab draws over its frozen page: the
 * element menu, the comment window, and the always-mounted live regions
 * (docs/designs/comments/html-preview-comments.md §10.3, §10.4, §10.8; R-001, R-002,
 * R-013).
 *
 * The menu is the shared `ContextMenu` – its `useOccluder('menu', true)`
 * swaps the native page for a still while it is open – with the comment items
 * of the menu matrix (spec 024 `design/menu-matrix.md`, shared with the
 * Markdown Preview through `hostMenu.ts`): "Add comment" in comment mode
 * (M-03), "Comment on this section" outside it (M-01, OD-01), and on a selection
 * "Comment on selection" then "Comment on the whole section" (M-02, M-04).
 * When main minted no draft, or comments are unavailable for the page, the
 * same items stay – disabled, each with its reason line (M-05, M-06, M-08,
 * M-10; C-19). Last, after a separator, **Copy selection** with its ⌘C / Ctrl+C
 * hint, as in the Markdown Preview (#463): disabled, never hidden, when no text
 * is selected. Choosing it returns focus to the page, as a dismissal does. The
 * window is {@link CommentWindow}.
 *
 * In Select mode (#509 S8c, D17) the menu is the Select menu instead: "Open
 * thread" first after a click on commented words (M33), the comment items, a
 * separator, then the `html-preview` prompts – Explain, Ask…, Change…,
 * Prompt… ({@link htmlPreviewPromptItems}) – and no Copy selection. A prompt
 * item counts as chosen, so the menu's close leaves focus alone; the prompt's
 * own end hands native focus back to the page (`onReturnToPage`, F9).
 *
 * The live regions are mounted for the tab's whole life and empty until they
 * speak: a region created together with its text is not announced. Polite:
 * mode changes and "Comment saved to {file}."; assertive: errors.
 *
 * @module HtmlPreviewPanel/comments/PreviewCommentsLayer
 */
import { useRef } from 'react'
import { useOptionalDialog } from '../../../Dialog/DialogContext'
import { htmlPreviewPromptItems } from './htmlPreviewPromptItems'
import type { AnchorSelection } from '../../../../../../shared/comments/anchorSel'
import { HTML_WORDS } from '../../../Comments/commentCopyWords'
import { hostMenuItems, hostMenuLabel } from '../../../Comments/overlay/hostMenu'
import type { ContextMenuItem } from '../../../ContextMenu/ContextMenu'
import { COPY_SELECTION_LABEL, clipboardIcon, clipboardShortcut } from '../../../ContextMenu/clipboardMenuItems'
import { TEST_IDS } from '../../../../constants/testids'
import type { DraftScope } from './previewCommentRequests'
import { renderIcon } from '../../../../utils/iconRegistry'
import type {
  CommentSaveRequest,
  CommentSaveResult,
  CommentUnavailableReason
} from '../../../../../../shared/ipc/preview-comment-schema'
import type { CommentIdentitySettings } from '../../../../../../shared/ipc/global-settings-schema'
import type { CommentListState } from '../../../../stores/usePreviewCommentStore'
import { ContextMenu } from '../../../ContextMenu/ContextMenu'
import { unavailableTooltip } from '../../../Comments/commentCopy'
import type { Box } from '../../../Comments/commentPlacement'
import type { IdentityFormData } from '../../../Comments/commentSchemas'
import { CommentWindow, type CommentWindowProps } from '../../../Comments/CommentWindow'
import type { CommentWindowRequest, ElementDraft } from '../../../Comments/commentWindowTypes'


/** Props for {@link PreviewCommentsLayer}. */
export interface PreviewCommentsLayerProps {
  readonly menu: ElementDraft | null
  /** Comment mode is on: the menu without a selection says "Add comment", else "Comment on this section" (default on). */
  readonly mode?: boolean
  /** Why comments are unavailable for the page (M-10): every item is disabled with that sentence. */
  readonly unavailable?: CommentUnavailableReason | null
  readonly request: CommentWindowRequest | null
  readonly list: CommentListState
  readonly identity: CommentIdentitySettings | null
  readonly notVisible: readonly string[]
  readonly polite: string
  readonly assertive: string
  readonly getArea: () => Box | null
  /** `chosen`: an item ran (focus goes on with it); else focus returns to the page. */
  readonly onMenuClose: (chosen: boolean) => void
  /** "Copy selection" ran: copy the page's selected text (#463). Absent: the item is disabled. */
  readonly onCopySelection?: () => void
  /** An item ran: open the window on the selected words, or on the whole element (the default). */
  readonly onAddComment: (draft: ElementDraft, scope?: DraftScope) => void
  /** `returnFocus: false` when the caller moves focus itself ("Go to tab"). */
  readonly onCloseWindow: (returnFocus?: boolean) => void
  /** A pin's thread view chose "New comment": show the new-comment view instead. */
  readonly onNewComment: (request: Extract<CommentWindowRequest, { kind: 'new' }>) => void
  /** "New comment" with no pin's draft: a drawer row, a step key (C-22). */
  readonly newOnThread?: CommentWindowProps['newOnThread']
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
 * The menu's Copy selection (#463): the Markdown Preview's label, icon and hint.
 * It leaves `chosen` unset, so focus goes back to the page, where the selection is.
 *
 * @param selection - The pick was made on selected text.
 * @param copy - Copies the page's selection; absent, the item is disabled.
 */
function copyItem(selection: boolean, copy: (() => void) | undefined): ContextMenuItem {
  return {
    label: COPY_SELECTION_LABEL,
    shortcut: clipboardShortcut('copy'),
    icon: clipboardIcon('copy'),
    disabled: !selection || copy === undefined,
    testId: TEST_IDS.CONTEXT_MENU_ITEM_COPY,
    action: () => copy?.()
  }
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
  const select = (props.mode ?? true) && props.onPromptSent !== undefined
  const canComment =
    menu !== null && menu.draftToken !== undefined && menu.draftKey !== undefined && menu.target !== undefined
  // Set by the item's action, read by the close that ContextMenu runs right after it.
  const chosen = useRef(false)
  const closeMenu = (): void => {
    props.onMenuClose(chosen.current)
    chosen.current = false
  }
  const selection = menu?.selection === true
  // M-10 first – nothing could be read, so nothing else is known – then main's refusal for this pick (M-05, M-06, M-08).
  const unavailable = props.unavailable ?? null
  const blocked =
    menu === null
      ? null
      : unavailable !== null
        ? unavailableTooltip(unavailable)
        : canComment
          ? null
          : HTML_WORDS.reasonText(menu.reason ?? 'not-commentable', menu.displayPath)
  // The matrix gives labels, order and each item's action, and keeps each item, disabled with its reason line,
  // when it cannot be used. The ref is written only on click; ContextMenu never runs a disabled item.
  const openThread = select && menu?.openThreadKeys !== undefined && props.onOpenThreads !== undefined ? () => props.onOpenThreads?.(menu) : undefined
  const commentItems: ContextMenuItem[] =
    menu === null
      ? []
      : hostMenuItems(
          { mode: props.mode ?? true, tag: menu.target?.tag ?? '', blocked, refused: null, words: HTML_WORDS, selection },
          { open: () => props.onAddComment(menu), openWords: () => props.onAddComment(menu, 'words'), openThread }
        ).map(item => ({
          ...item,
          icon: renderIcon(item.testId === TEST_IDS.COMMENT_MENU_OPEN_THREAD ? 'message-square' : 'message-square-plus', { size: 16, 'aria-hidden': true }),
          action: () => {
            chosen.current = true
            item.action()
          }
        }))
  const trailing: ContextMenuItem[] =
    menu === null
      ? []
      : select
        ? htmlPreviewPromptItems({
            menu,
            showPrompt: dialog?.showPrompt,
            confirm: dialog?.showConfirm ?? (async () => false),
            announce: text => props.onPromptSent?.(text),
            onDialog: props.onPromptDialog,
            onDone: () => props.onReturnToPage?.()
            // Chosen: the menu's close leaves focus alone; the prompt's end returns it (F9).
          }).map(({ iconName, ...item }) => ({
            ...item,
            icon: renderIcon(iconName, { size: 16, 'aria-hidden': true }),
            action: () => {
              chosen.current = true
              item.action()
            }
          }))
        : [copyItem(selection, props.onCopySelection)]
  const items: ContextMenuItem[] = menu === null ? [] : [...commentItems, { separator: true } as ContextMenuItem, ...trailing]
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
      <div className="erf-band__announce" aria-live="assertive" data-testid="comment-alert">
        {props.assertive}
      </div>
      {menu !== null && (
        <ContextMenu
          x={menu.point.x}
          y={menu.point.y}
          ariaLabel={hostMenuLabel({ tag: menu.target?.tag ?? '', words: HTML_WORDS, selection })}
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
          getArea={props.getArea}
          now={props.now}
          onClose={props.onCloseWindow}
          onNewComment={props.onNewComment}
          newOnThread={props.newOnThread}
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
