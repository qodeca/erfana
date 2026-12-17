// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Comments – the thread dialog with one open thread (#530 slice 7, design
 * frame #dialog-thread; § Dialogs): the earlier comments in their scroll
 * region, the reply field under them ("Reply", "Saves into {file}.", the
 * counter) with the "⌘Enter to reply · Esc to close" hint under it, and the
 * footer on one row – Open in file and Resolve at its start, then Cancel, then
 * Reply.
 *
 * - Resolve is "Resolve and next" while the stepper is shown (C-13, R-06).
 * - Resolve leads – primary, and the window's first focus – where the work was
 *   probably done (C-05, C-06: S-03 – S-05); Reply is the primary otherwise.
 * - "Reply and resolve" joins the footer's start while there is text to send.
 *
 * @module components/Comments/ThreadReplyDialog
 */
import type { ReactNode, Ref } from 'react'
import type { CommentThreadView } from '../../../../shared/ipc/preview-comment-schema'
import { dialogHint } from '../Dialog/dialogWords'
import type { ThreadContext } from './CommentThread'
import { WINDOW_COPY } from './commentWindowCopy'
import { ReplyField, replyButtons, useThreadReply } from './useThreadReply'
import { TEST_IDS } from '../../constants/testids'

/** Props for {@link ThreadReplyDialog}. */
export interface ThreadReplyDialogProps {
  readonly ctx: ThreadContext
  /** The one open thread the reply goes to. */
  readonly thread: CommentThreadView
  /** The banners above the list. */
  readonly banners: ReactNode
  /** The comments' scroll region. */
  readonly list: ReactNode
  readonly openInFile: ReactNode
  readonly cancel: ReactNode
  /** Resolve leads (S-03 – S-05). */
  readonly leads: boolean
  /** Takes the leading Resolve, for the window's first focus. */
  readonly leadRef?: Ref<HTMLButtonElement>
  /** With the stepper: Resolve is "Resolve and next", which the window runs. */
  readonly onResolveAndNext?: (thread: CommentThreadView) => void
}

/**
 * The body and foot of a thread with one open thread.
 *
 * @param props - {@link ThreadReplyDialogProps}
 * @returns The body and the footer.
 */
export function ThreadReplyDialog({ ctx, thread, banners, list, openInFile, cancel, leads, leadRef, onResolveAndNext }: ThreadReplyDialogProps): React.JSX.Element {
  const box = useThreadReply(ctx, thread)
  const next = onResolveAndNext
  const buttons = replyButtons(
    ctx,
    box,
    leads,
    leads ? leadRef : undefined,
    next === undefined ? undefined : { label: WINDOW_COPY.resolveAndNext, testId: TEST_IDS.COMMENT_RESOLVE_NEXT },
    next === undefined ? undefined : () => next(thread)
  )
  return (
    <>
      <div className="erf-comment-window__body">
        {banners}
        {list}
        <div className="erf-comment-thread__reply">
          <ReplyField ctx={ctx} box={box} />
        </div>
        {/* UAT #530: above the footer, not in it – with Open in file, Resolve, Cancel and Reply it pushed Reply onto a second row. */}
        <span className="dialog-hint erf-comment-window__key-hint">{dialogHint('reply')}</span>
      </div>
      <div className="erf-comment-window__foot erf-comment-window__foot--one-row">
        <span className="erf-comment-window__foot-start">
          {openInFile}
          {buttons.resolve}
          {buttons.replyAndResolve}
        </span>
        {cancel}
        {buttons.reply}
      </div>
    </>
  )
}
