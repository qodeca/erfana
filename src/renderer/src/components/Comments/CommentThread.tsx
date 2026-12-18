// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments – one thread in the comment window
 * (docs/designs/comments/html-preview-comments.md §7.7, §10.4; R-004, R-017;
 * docs/designs/comments/html-comments/window.html "A thread").
 *
 * - Replies one level deep; a resolved thread folds to one line.
 * - Each message – its `…` menu, edit and delete – is `CommentMessageView`
 *   (CommentMessage.tsx).
 * - A read-only file (§10.4 read-only state) shows no menu, no reply box and
 *   no Resolve.
 *
 * All text is untrusted and drawn through {@link VisibleText} (SEC-19); in an
 * attribute value (`title`, `aria-label`) through `visibleString`.
 *
 * While a write on the thread is still being written (`COMMENT_SAVE_PENDING`,
 * `commentPendingWrites`) the reply field is read-only and Reply says
 * "Saving…": a second reply of the same text cannot be sent. A pending reply
 * that lands empties the field; one that is refused leaves the text.
 *
 * Typed reply and edit text lives in `commentDrafts` (keyed per thread and per
 * message), so Esc, an outside click or a closed window never loses it. Esc
 * backs out of an open edit or delete confirmation first (`useInnerStep`).
 * Focus never drops to `<body>`: an edit takes focus in its field; leaving it,
 * or cancelling a delete, returns focus to the message's `…` button; Resolve
 * and Re-open move it to the control that replaces them (Re-open, or the
 * reply field).
 *
 * @module HtmlPreviewPanel/comments/CommentThread
 */
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { ReplyField, replyButtons, useThreadReply } from './useThreadReply'
import { renderIcon } from '../../utils/iconRegistry'
import type {
  CommentSaveRequest,
  CommentThreadView
} from '../../../../shared/ipc/preview-comment-schema'
import { COPY } from './commentCopy'
import { formatCommentTime, visibleString } from './commentFormat'
import { CommentMessageView } from './CommentMessage'
import { DialogButton, VisibleText } from './CommentParts'
import { WINDOW_COPY } from './commentWindowCopy'
import { TEST_IDS } from '../../constants/testids'

/** A write the thread asks the window to make; resolves whether it was saved. */
export type RunCommentOp = (request: CommentSaveRequest) => Promise<boolean>

/**
 * Where focus goes once a status change has re-rendered the thread: the
 * resolved line's Re-open, or the open thread's reply field.
 */
export interface FocusAfter {
  readonly threadKey: string
  readonly target: 'reopen' | 'reply'
}

/** What every part of a thread needs from the window. */
export interface ThreadContext {
  readonly panelId: string
  readonly fileKey: string
  /** The file as the reader knows it, for "removed from {file}". */
  readonly file: string
  /** No reply, edit, delete or resolve. */
  readonly readOnly: boolean
  readonly now: Date
  readonly locale?: string
  /** Names carried by more than one email in this window – those print the email. */
  readonly sharedNames: ReadonlySet<string>
  /**
   * The view holds exactly one open thread, so its Reply is the view's one
   * primary action. With several, every Reply is secondary: a row of violet
   * buttons ranks nothing (§19 Rev 4 "open in source and button sizes").
   */
  readonly replyIsPrimary: boolean
  readonly run: RunCommentOp
  /** Copy a message's text (P-F20): the window says how it went. */
  readonly onCopyText: (text: string) => void
  /** The focus a status change asked for, until a control takes it. */
  readonly focusAfter: FocusAfter | null
  /** Ask for (or, with `null`, drop) the focus after a status change. */
  readonly setFocusAfter: (next: FocusAfter | null) => void
  /** Message ids each thread had when the window first showed it (W-03 "New since you opened"). */
  readonly seen?: ReadonlyMap<string, ReadonlySet<string>>
  /** The file changed under the window (W-03): the divider is drawn. */
  readonly updated?: boolean
}

/** Props for {@link CommentThread}. */
export interface CommentThreadProps {
  readonly ctx: ThreadContext
  readonly thread: CommentThreadView
  /**
   * Resolve leads: primary, last, and focused when the window opens – the
   * states that usually mean the work was done (C-05, C-06: S-03 – S-05).
   */
  readonly resolveLeads?: boolean
  /** Takes the leading Resolve, for the window's first focus. */
  readonly resolveRef?: React.Ref<HTMLButtonElement>
}

/** A reply box with Resolve, inside its thread: a view with several open threads (R-21). */
function ReplyBox({ ctx, thread, resolveLeads = false, resolveRef }: CommentThreadProps): React.JSX.Element {
  const box = useThreadReply(ctx, thread)
  const buttons = replyButtons(ctx, box, resolveLeads, resolveRef)
  // One row, primary last: Resolve leads in S-03 – S-05.
  const actions = resolveLeads ? (
    <>
      {buttons.replyAndResolve}
      {buttons.reply}
      {buttons.resolve}
    </>
  ) : (
    <>
      {buttons.resolve}
      {buttons.replyAndResolve}
      {buttons.reply}
    </>
  )
  return (
    <div className="erf-comment-thread__reply">
      <ReplyField ctx={ctx} box={box} compact />
      <div className="erf-comment-thread__actions">{actions}</div>
    </div>
  )
}

/** "New since you opened" above the first message the window had not seen, after the file changed (W-03). */
function isFirstNew(ctx: ThreadContext, thread: CommentThreadView, index: number): boolean {
  const seen = ctx.seen?.get(thread.threadKey)
  if (ctx.updated !== true || seen === undefined) return false
  const firstNew = thread.messages.findIndex(message => !seen.has(message.id))
  return firstNew > 0 && firstNew === index
}

/** The W-03 divider. */
function NewSince(): React.JSX.Element {
  return (
    <p className="erf-comment-divider" role="separator" data-testid={TEST_IDS.COMMENT_NEW_SINCE}>
      <span>{WINDOW_COPY.newSince}</span>
    </p>
  )
}

/**
 * An open thread: its messages, its replies indented one level, and – unless
 * the dialog draws them under the list (`replyInFoot`, one open thread) – the
 * reply box with Resolve.
 *
 * @param props - {@link CommentThreadProps}
 * @returns The thread section.
 */
export function CommentThread({ ctx, thread, resolveLeads, resolveRef, replyInFoot = false }: CommentThreadProps & { readonly replyInFoot?: boolean }): React.JSX.Element {
  const [first, ...replies] = thread.messages
  return (
    <section
      className="erf-comment-thread"
      aria-label={`Conversation started by ${visibleString(first.by.name)}`}
      data-testid={TEST_IDS.COMMENT_THREAD}
    >
      <CommentMessageView ctx={ctx} thread={thread} message={first} first />
      {replies.length > 0 && (
        <div className="erf-comment-replies">
          {replies.map((message, i) => (
            <Fragment key={message.id}>
              {isFirstNew(ctx, thread, i + 1) && <NewSince />}
              <CommentMessageView ctx={ctx} thread={thread} message={message} first={false} />
            </Fragment>
          ))}
        </div>
      )}
      {!ctx.readOnly && !replyInFoot && <ReplyBox ctx={ctx} thread={thread} resolveLeads={resolveLeads} resolveRef={resolveRef} />}
    </section>
  )
}

/**
 * A resolved thread, folded to one line: who resolved it and when, Re-open,
 * and a disclosure that shows the messages.
 *
 * @param props - {@link CommentThreadProps}
 * @returns The folded thread.
 */
export function ResolvedThread({ ctx, thread }: CommentThreadProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  const reopenRef = useRef<HTMLButtonElement>(null)
  const { focusAfter, setFocusAfter } = ctx
  // Resolved from the open thread: Re-open replaces Resolve.
  useEffect(() => {
    if (focusAfter?.threadKey !== thread.threadKey || focusAfter.target !== 'reopen') return
    reopenRef.current?.focus()
    setFocusAfter(null)
  }, [focusAfter, setFocusAfter, thread.threadKey])
  const by = thread.resolved?.by.name
  const at = thread.resolved ? formatCommentTime(thread.resolved.at, ctx.now, ctx.locale) : null
  return (
    <div className="erf-comment-resolved" data-testid={TEST_IDS.COMMENT_RESOLVED_THREAD}>
      <span className="erf-comment-resolved__text">
        <span className="erf-comment-resolved__icon">
          {renderIcon('check', { size: 14, 'aria-hidden': true })}
        </span>
        <span>
          {by !== undefined && at !== null ? (
            <>
              {'Resolved by '}
              <bdi>
                <VisibleText text={by} />
              </bdi>
              {' · '}
              <time dateTime={thread.resolved?.at}>{at}</time>
            </>
          ) : (
            'Resolved'
          )}
        </span>
      </span>
      {!ctx.readOnly && (
        <DialogButton
          variant="secondary"
          buttonRef={reopenRef}
          onClick={() => {
            setFocusAfter({ threadKey: thread.threadKey, target: 'reply' })
            void ctx
              .run({
                panelId: ctx.panelId,
                fileKey: ctx.fileKey,
                threadKey: thread.threadKey,
                rawHash: thread.rawHash,
                op: 'setStatus',
                status: 'open'
              })
              .then(ok => {
                if (!ok) setFocusAfter(null)
              })
          }}
          testId={TEST_IDS.COMMENT_REOPEN}
        >
          {COPY.reopen}
        </DialogButton>
      )}
      <button
        type="button"
        className="erf-comment-icon-btn"
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label="Show the resolved conversation"
        onClick={() => setOpen(!open)}
      >
        {open
          ? renderIcon('chevron-up', { size: 16, 'aria-hidden': true })
          : renderIcon('chevron-down', { size: 16, 'aria-hidden': true })}
      </button>
      <div className="erf-comment-resolved__body" id={bodyId} hidden={!open}>
        {open && (
          <section className="erf-comment-thread" aria-label="Resolved conversation">
            {thread.messages.map((message, index) => (
              <CommentMessageView
                key={message.id}
                ctx={ctx}
                thread={thread}
                message={message}
                first={index === 0}
              />
            ))}
          </section>
        )}
      </div>
    </div>
  )
}
