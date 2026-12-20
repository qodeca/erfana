// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – inner steps of the comment window, shared by every preview
 * (docs/designs/comments/html-preview-comments.md §10.9; spec 024
 * architecture note 001 § 8 C22).
 *
 * - {@link CommentStepsContext} / {@link useInnerStep}: an open inner step of
 *   the comment window (an edit, a delete confirmation, the inline identity
 *   editor) registers how to back out of it. Esc or an outside click then
 *   backs out of the newest step instead of closing the window – and backing
 *   out keeps any typed text in the session drafts.
 *
 * @module Comments/commentLive
 */
import { createContext, useContext, useEffect } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import { showGlobalToast } from '../Toast/toastService'
import type { CommentDirtyGuard } from '../../hooks/useCommentDirtyGuard'
import { COMMENT_TOAST_COPY } from './commentCopy'

/** How the comment window's dismiss reaches the open inner steps. */
export interface CommentSteps {
  /** Register a step's back-out; returns the unregister function. */
  readonly register: (cancel: () => void) => () => void
}

/** Outside a comment window there are no steps. */
export const CommentStepsContext = createContext<CommentSteps>({
  register: () => () => {}
})

/**
 * Register an inner step while `active`, so Esc backs out of it first.
 *
 * @param active - Whether the step is open.
 * @param cancel - Back out of the step (keep typed text).
 */
export function useInnerStep(active: boolean, cancel: () => void): void {
  const { register } = useContext(CommentStepsContext)
  // Read only when Esc arrives – an event, never during render.
  const latest = useLatestRef(cancel)
  useEffect(() => {
    if (!active) return undefined
    return register(() => latest.current())
  }, [active, register, latest])
}

/**
 * The session-draft keys for typed text that is not a new comment.
 *
 * @example
 * ```ts
 * commentDrafts.set(replyDraftKey(panelId, fileKey, threadKey), text)
 * ```
 */
export const replyDraftKey = (panelId: string, fileKey: string, threadKey: string): string =>
  ['reply', panelId, fileKey, threadKey].join('|')

/**
 * The draft key of an edit of one message. The thread key is part of it: a
 * hand-edited file may repeat a message id across threads.
 */
export const editDraftKey = (
  panelId: string,
  fileKey: string,
  threadKey: string,
  messageId: string
): string => ['edit', panelId, fileKey, threadKey, messageId].join('|')

/**
 * T7 / T8 (#530 A26): the unsaved-source banner went because the other tab is
 * clean – a toast says why, once per clearing, and nothing is added inside the
 * dialog. "Saved" when our Save wrote the tab, "No unsaved changes" when it
 * became clean some other way (its changes were discarded).
 *
 * @param cleared - How the tab became clean, or `null` (`useCommentDirtyGuard`).
 * @param unsaved - The tab still holds unsaved changes: no toast yet.
 */
export function useClearedToast(cleared: CommentDirtyGuard['cleared'], unsaved: boolean): void {
  useEffect(() => {
    if (cleared === null || unsaved) return
    showGlobalToast(
      cleared === 'saved'
        ? { type: 'info', title: COMMENT_TOAST_COPY.savedTitle, message: COMMENT_TOAST_COPY.savedMessage }
        : { type: 'info', title: COMMENT_TOAST_COPY.noUnsavedTitle, message: COMMENT_TOAST_COPY.noUnsavedMessage }
    )
  }, [cleared, unsaved])
}
