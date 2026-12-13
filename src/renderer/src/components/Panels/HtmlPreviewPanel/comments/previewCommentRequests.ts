// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments – the comment window a draft opens, and the save it
 * sends (spec 024 024-FR-004, 024-AC-004; comments-v2 C-07).
 *
 * A draft from main carries the target's text as main parsed it, and – when
 * the pick was made on a selection that main found in the file – the words'
 * range in it. "Comment on selection" opens the window on that range; "Comment
 * on the whole element", "Add comment" and "Comment on this section" open it with
 * no words chosen, the Comment on specific words field starting from the whole text.
 *
 * @module HtmlPreviewPanel/comments/previewCommentRequests
 */
import type { AnchorSelection } from '../../../../../../shared/comments/anchorSel'
import type { CommentSaveRequest } from '../../../../../../shared/ipc/preview-comment-schema'
import type { Box } from '../../../Comments/commentPlacement'
import type { DrawerRow } from '../../../Comments/commentRows'
import { pinDraftOf, type CommentWindowRequest, type ElementDraft, type NewCommentWords, type PinDraft } from '../../../Comments/commentWindowTypes'

/**
 * The thread window a pin's event opens, with the draft main sent for "New comment".
 *
 * @param panelId - The panel.
 * @param pin - Main's event: an icon click, or a pick on a commented element.
 * @param listAfter - The list generation the window must not be older than (M2).
 * @param mode - Comment mode is on: off, the click opens on the title (state table, first-focus exception).
 * @returns The threads-view request.
 */
export function pinWindowRequest(panelId: string, pin: PinDraft, listAfter: number, mode: boolean): CommentWindowRequest {
  return {
    kind: 'threads',
    panelId,
    fileKey: pin.fileKey,
    threadKeys: pin.threadKeys,
    blockKeys: pin.blockKeys,
    point: pin.point,
    opener: 'page',
    listAfter,
    ...(mode ? {} : { outsideMode: true as const }),
    ...pinDraftOf(pin),
    target: pin.target,
    file: { fileKey: pin.fileKey, displayPath: pin.displayPath, filePath: pin.filePath, frame: pin.frame }
  }
}

/**
 * The Select menu's "Open thread" (#509 M33): the threads on the commented words the click landed on,
 * opened as the pin's window opens them – no damaged blocks – with the menu's draft for "New comment".
 *
 * @returns The threads-view request, or `null` when the menu names no thread.
 */
export function openThreadsRequest(panelId: string, menu: ElementDraft, listAfter: number, mode: boolean): CommentWindowRequest | null {
  const threadKeys = menu.openThreadKeys
  if (threadKeys === undefined || threadKeys.length === 0) return null
  const { point, displayPath, filePath, frame, fileKey, draftToken, draftKey, target } = menu
  const pin: PinDraft = { panelId, kind: 'icon', point, displayPath, filePath, frame, fileKey, threadKeys, blockKeys: [], draftToken, draftKey, target }
  return pinWindowRequest(panelId, pin, listAfter, mode)
}

/** What a menu item or a pick comments on: the selected words, or the whole element. */
export type DraftScope = 'words' | 'whole'

/** The draft's words for `scope`; none when main sent no text. */
export function wordsOf(draft: ElementDraft, scope: DraftScope): NewCommentWords | undefined {
  const words = draft.words
  if (words === undefined) return undefined
  return scope === 'words' ? words : { ...words, start: 0, end: 0, cut: false }
}

/**
 * The new-comment window for `draft`, or `null` when main minted no draft
 * (the element cannot take a comment).
 */
export function newCommentRequest(
  panelId: string,
  draft: ElementDraft,
  scope: DraftScope
): Extract<CommentWindowRequest, { kind: 'new' }> | null {
  const { draftToken, draftKey, target } = draft
  if (draftToken === undefined || draftKey === undefined || target === undefined) return null
  const words = wordsOf(draft, scope)
  return {
    kind: 'new',
    panelId,
    draftToken,
    draftKey,
    target,
    file: draft,
    point: draft.point,
    opener: 'page',
    ...(words === undefined ? {} : { words }),
    // The words are not in the file as written: the window says the comment is on the whole element (024-FR-004).
    ...(scope === 'words' && draft.wordsMissing === true ? { wordsMissing: true as const } : {})
  }
}

/** A save with the words the window chose; a comment on the whole element sends none. */
export function withWords(request: CommentSaveRequest, sel: AnchorSelection | undefined): CommentSaveRequest {
  if (request.op !== 'add' || sel === undefined) return request
  return { ...request, sel: { exact: sel.exact, prefix: sel.prefix, suffix: sel.suffix } }
}

/**
 * Whether closing the window hands native focus to the page: the page opened
 * it, and the close leaves focus to the window ("Go to tab" moves it itself).
 *
 * @param request - The window closing.
 * @param returnFocus - `false` when the caller moves focus itself.
 * @returns `true` when the page takes focus back.
 */
export function closeReturnsToPage(request: CommentWindowRequest | null, returnFocus: boolean): boolean {
  return returnFocus && request?.opener === 'page'
}

/** What a thread window needs from a drawer row – or from a step key's target (C-13). */
export type RowTarget = Pick<DrawerRow, 'fileKey' | 'displayPath' | 'filePath' | 'frame' | 'threadKey' | 'blockKey'>

/**
 * The thread (or block) window a drawer row's Open asks for, or a step from the page (C-13).
 *
 * @param panelId - The panel.
 * @param row - The row, or a step key's target in a row's shape.
 * @param point - Where the window is anchored.
 * @param listAfter - The list generation the window must not be older than (M2).
 * @param opener - `'page'` for a step key pressed in the page: closing the window hands focus back to it.
 * @returns The threads-view request.
 */
export function rowWindowRequest(
  panelId: string,
  row: RowTarget,
  point: { readonly x: number; readonly y: number },
  listAfter: number,
  opener: 'page' | 'drawer' = 'drawer'
): CommentWindowRequest {
  return {
    kind: 'threads',
    panelId,
    fileKey: row.fileKey,
    threadKeys: row.threadKey !== undefined ? [row.threadKey] : [],
    blockKeys: row.blockKey !== undefined ? [row.blockKey] : [],
    point,
    opener,
    listAfter,
    // The file, so a failed list read can name it (M7).
    file: { fileKey: row.fileKey, displayPath: row.displayPath, filePath: row.filePath, frame: row.frame }
  }
}

/** The middle of a box: where a window opened from the drawer is anchored. */
export function centreOf(box: Box | null): { x: number; y: number } {
  if (box === null) return { x: 0, y: 0 }
  return { x: box.left + box.width / 2, y: box.top + box.height / 3 }
}
