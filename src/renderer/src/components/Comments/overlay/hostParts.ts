// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Small pure parts of the renderer's comment overlay host
 * (`useCommentOverlayHost.ts`): a pick's draft key, the toolbar counts, and
 * where a window opened on a target is anchored.
 *
 * @module components/Comments/overlay/hostParts
 */
import { hashText } from '../../../../../shared/comments/blocks'
import type { PickedTargetRequest } from '../../../../../shared/ipc/file-comment-schema'
import type { CommentFileView } from '../../../../../shared/ipc/comment-common-schema'
import type { CommentUnavailableReason } from '../../../../../shared/ipc/preview-comment-schema'
import type { CommentCounts } from '../../../stores/usePreviewCommentStore'
import type { CommentWords } from '../commentCopyWords'
import { listCounts } from '../commentRows'

/** A pick's draft key: 128 bits of the target's place, so the same target gets its text back. */
export function draftKeyOf(pick: PickedTargetRequest): string {
  return hashText(`${pick.lineStart}|${pick.tag}|${pick.ordinal}|${pick.quote?.exact ?? ''}`).slice(0, 32)
}

/**
 * Toolbar counts from the list (OD-04; state table § 1 "Toolbar"): `open` is
 * every open comment, found or not; `attention` is the damaged comments only,
 * the ▲ badge; newer-format comments count in neither.
 */
export function countsOf(file: CommentFileView | null): CommentCounts | null {
  if (file === null) return null
  const { open, resolved, damaged } = listCounts([file])
  return { open, resolved, attention: damaged }
}

/** The toolbar's counts ({@link countsOf}) and its changed count (R-14), read once from the list. */
export function toolbarCounts(file: CommentFileView | null): { readonly counts: CommentCounts | null; readonly changed: number } {
  return { counts: countsOf(file), changed: file === null ? 0 : listCounts([file]).changed }
}

/** The preview's viewport as a pick records it: size, pixel ratio and scroll. */
export function viewOf(el: HTMLElement | null): { w: number; h: number; dpr: number; x: number; y: number } {
  return {
    w: Math.round(el?.clientWidth ?? 0),
    h: Math.round(el?.clientHeight ?? 0),
    dpr: window.devicePixelRatio || 1,
    x: 0,
    y: Math.round(el?.scrollTop ?? 0)
  }
}

/**
 * Why nothing about this file can be read (F-05): the count goes disabled with
 * the reason, as in the HTML Preview; `null` while something can be, or a read
 * may yet work (F-07).
 */
export function unavailableOf(off: boolean, unreadable: boolean, file: CommentFileView | null): CommentUnavailableReason | null {
  if (off) return 'disabled'
  if (unreadable) return 'prepare-failed'
  return file?.readOnlyReason === 'encoding' || file?.readOnlyReason === 'too-large' ? file.readOnlyReason : null
}

/**
 * Why `file` takes no new comment – read-only, or full at 500 comments, where
 * replies, edits and resolves still work (spec 024 state table F-04) – as the
 * window, the menu and the mode tooltip word it; `null` when it takes one.
 */
export function noNewCommentText(file: CommentFileView | null, fileName: string, words: CommentWords): string | null {
  if (file === null) return null
  if (!file.writable) return words.reasonText(file.readOnlyReason ?? 'read-only', fileName)
  return file.addRefusal === undefined ? null : words.reasonText(file.addRefusal, fileName)
}
