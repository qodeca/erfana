// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments, in both previews – what the panel does when a write that was
 * answered "still saving" settles (docs/designs/comments/html-preview-comments.md
 * §8 Rev 3 note, §19 "Save pending settles").
 *
 * - **Landed**: the new-comment window that sent it closes, as after a normal
 *   save. Main re-sends the counts, so the list is read again without being
 *   asked here; a renderer-hosted preview, which hears of a file only from a
 *   watcher that can stay silent, passes `onSettled`.
 * - **Refused**: an open window words its own refusal and offers Save again;
 *   the text is still in the session drafts either way.
 *
 * @module HtmlPreviewPanel/comments/useCommentSettleNotices
 */
import { useEffect } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import { onCommentWriteSettled } from './commentPendingWrites'
import type { CommentWindowRequest } from './commentWindowTypes'

/** Options for {@link useCommentSettleNotices}. */
export interface CommentSettleNoticeOptions {
  readonly panelId: string
  /** The window the tab shows now, if any. */
  readonly request: CommentWindowRequest | null
  /** Close the window, returning focus as Cancel would. */
  readonly closeWindow: () => void
  /** After the write settled: the file may have changed. */
  readonly onSettled?: (ok: boolean) => void
}

/**
 * Follows how a tab's pending writes ended (see the module comment).
 *
 * @param options - {@link CommentSettleNoticeOptions}
 */
export function useCommentSettleNotices(options: CommentSettleNoticeOptions): void {
  const latest = useLatestRef(options)
  useEffect(
    () =>
      onCommentWriteSettled(settled => {
        const { panelId, request, closeWindow, onSettled } = latest.current
        if (settled.request.panelId !== panelId) return
        if (settled.event.ok) {
          const sentByThisWindow =
            request?.kind === 'new' &&
            settled.request.op === 'add' &&
            request.draftToken === settled.request.draftToken
          if (sentByThisWindow) closeWindow()
        }
        onSettled?.(settled.event.ok)
      }),
    [latest]
  )
}
