// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – one open thread's reply: its typed text, its writes (Reply,
 * Resolve, Reply and resolve – C-13) and the parts that draw them. Shared by
 * the reply box inside a thread (a view with several open threads, R-21) and
 * the thread dialog's own field and footer (one open thread – #530 slice 7,
 * #dialog-thread: the field under the earlier comments, Open in file and
 * Resolve at the footer's start, Cancel then Reply at its end).
 *
 * - Typed text lives in `commentDrafts`, keyed per thread, so Esc, an outside
 *   click or a closed window never loses it.
 * - While a write on the thread is still being written (`COMMENT_SAVE_PENDING`)
 *   the field is read-only and Reply says "Saving…": a second reply of the
 *   same text cannot be sent. A pending reply that lands empties the field.
 * - Resolve moves focus to the Re-open that replaces it; Re-open on the
 *   resolved line moves it back to this field (`focusAfter`).
 *
 * @module components/Comments/useThreadReply
 */
import { useEffect, useRef, useState } from 'react'
import type { CommentThreadView } from '../../../../shared/ipc/preview-comment-schema'
import { commentDrafts } from '../../stores/usePreviewCommentStore'
import { COPY, fieldHint, saveShortcutAria, saveShortcutLabel } from './commentCopy'
import { replyDraftKey } from './commentLive'
import { onCommentWriteSettled, useCommentWritePending } from './commentPendingWrites'
import { validateCommentText } from './commentSchemas'
import { CommentField, DialogButton } from './CommentParts'
import { WINDOW_COPY } from './commentWindowCopy'
import type { ThreadContext } from './CommentThread'
import { REPLY_FIELD_LABEL, REPLY_LABEL } from '../Dialog/dialogWords'
import { TEST_IDS } from '../../constants/testids'

/** One thread's reply state and writes. */
export interface ThreadReply {
  readonly thread: CommentThreadView
  readonly text: string
  readonly setText: (value: string) => void
  readonly error: string | null
  /** A write from here is running. */
  readonly busy: boolean
  /** A write on this thread is still being written, from here or an earlier window. */
  readonly pending: boolean
  readonly fieldRef: React.RefObject<HTMLTextAreaElement>
  readonly reply: () => Promise<void>
  readonly resolve: () => Promise<void>
  readonly replyAndResolve: () => Promise<void>
}

/**
 * The reply of one open thread.
 *
 * @param ctx - The window's thread context.
 * @param thread - The open thread.
 * @returns {@link ThreadReply}
 */
export function useThreadReply(ctx: ThreadContext, thread: CommentThreadView): ThreadReply {
  const key = replyDraftKey(ctx.panelId, ctx.fileKey, thread.threadKey)
  const [text, setTextState] = useState(() => commentDrafts.get(key))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // A write on this thread still being written: no second one (H1).
  const pending = useCommentWritePending(ctx.panelId, thread.threadKey)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const { focusAfter, setFocusAfter } = ctx
  // A reply answered "still saving" landed: its text is spent (the draft is cleared already).
  useEffect(
    () =>
      onCommentWriteSettled(({ event, request }) => {
        if (event.ok && request.op === 'reply' && request.panelId === ctx.panelId && request.threadKey === thread.threadKey) {
          setTextState('')
          // UAT #530: focus left on the now-blocked Reply moves to the emptied field.
          const active = document.activeElement
          if (active instanceof HTMLElement && active.dataset.testid === TEST_IDS.COMMENT_REPLY) fieldRef.current?.focus()
        }
      }),
    [ctx.panelId, thread.threadKey]
  )
  // Re-opened from the resolved line: the reply field replaces Re-open.
  useEffect(() => {
    if (focusAfter?.threadKey !== thread.threadKey || focusAfter.target !== 'reply') return
    fieldRef.current?.focus()
    setFocusAfter(null)
  }, [focusAfter, setFocusAfter, thread.threadKey])
  const target = { panelId: ctx.panelId, fileKey: ctx.fileKey, threadKey: thread.threadKey, rawHash: thread.rawHash }

  const setText = (value: string): void => {
    setTextState(value)
    commentDrafts.set(key, value)
    setError(null)
  }

  /** The typed text, checked; `null` with the field's error shown and focused when it cannot be sent. */
  const checked = (): string | null => {
    const result = validateCommentText(text)
    if (result.ok) return result.text
    setError(result.error)
    fieldRef.current?.focus()
    return null
  }

  const spend = (): void => {
    setTextState('')
    commentDrafts.clear(key)
  }

  const reply = async (): Promise<void> => {
    if (busy || pending) return
    const sent = checked()
    if (sent === null) return
    setBusy(true)
    const ok = await ctx.run({ ...target, op: 'reply', text: sent })
    setBusy(false)
    if (!ok) return
    spend()
    // UAT #530: the next reply starts in the emptied field, never on the now-blocked Reply.
    fieldRef.current?.focus()
  }

  const resolve = async (): Promise<void> => {
    if (pending) return
    setFocusAfter({ threadKey: thread.threadKey, target: 'reopen' })
    const ok = await ctx.run({ ...target, op: 'setStatus', status: 'resolved' })
    if (!ok) setFocusAfter(null)
  }

  // "Reply and resolve" (C-13): one write that adds the reply and resolves the thread.
  const replyAndResolve = async (): Promise<void> => {
    if (busy || pending) return
    const sent = checked()
    if (sent === null) return
    setBusy(true)
    setFocusAfter({ threadKey: thread.threadKey, target: 'reopen' })
    const ok = await ctx.run({ ...target, op: 'reply', text: sent, resolve: true })
    setBusy(false)
    if (ok) spend()
    else setFocusAfter(null)
  }

  return { thread, text, setText, error, busy, pending, fieldRef, reply, resolve, replyAndResolve }
}

/** The reply field: label "Reply", "Saves into {file}.", the counter; Cmd/Ctrl+Enter replies. */
export function ReplyField({ ctx, box, compact = false }: { readonly ctx: ThreadContext; readonly box: ThreadReply; readonly compact?: boolean }): React.JSX.Element {
  return (
    <CommentField
      label={REPLY_FIELD_LABEL}
      value={box.text}
      onChange={box.setText}
      onSubmit={() => void box.reply()}
      hint={fieldHint(ctx.file)}
      error={box.error}
      compact={compact}
      readOnly={box.pending && !box.busy}
      textareaRef={box.fieldRef}
      testId={TEST_IDS.COMMENT_REPLY_FIELD}
    />
  )
}

/** The reply's buttons, each drawn where its layout puts it. */
export interface ReplyButtons {
  readonly resolve: React.JSX.Element
  /** Only while there is text to send with it. */
  readonly replyAndResolve: React.JSX.Element | null
  readonly reply: React.JSX.Element
}

/**
 * The reply's buttons. Resolve leads – primary, and the window's first focus –
 * where the work was probably done (C-05, C-06: S-03 – S-05); otherwise Reply
 * is the primary when it is the view's one reply.
 *
 * @param ctx - The window's thread context.
 * @param box - The thread's reply.
 * @param resolveLeads - The thread's state makes Resolve the main action.
 * @param resolveRef - Takes the leading Resolve.
 * @param resolveLabel - "Resolve", or "Resolve and next" with the stepper (C-13).
 * @param onResolve - What Resolve does; the thread's own resolve by default.
 * @returns The buttons.
 */
export function replyButtons(
  ctx: ThreadContext,
  box: ThreadReply,
  resolveLeads: boolean,
  resolveRef?: React.Ref<HTMLButtonElement>,
  resolveLabel: { readonly label: string; readonly testId: string } = { label: COPY.resolve, testId: TEST_IDS.COMMENT_RESOLVE },
  onResolve: () => void = () => void box.resolve()
): ReplyButtons {
  const hasText = box.text.trim() !== ''
  const working = box.busy || box.pending
  return {
    resolve: (
      <DialogButton variant={resolveLeads ? 'primary' : 'secondary'} buttonRef={resolveRef} onClick={onResolve} testId={resolveLabel.testId}>
        {resolveLabel.label}
      </DialogButton>
    ),
    replyAndResolve: hasText ? (
      <DialogButton variant="secondary" busy={working} onClick={() => void box.replyAndResolve()} testId={TEST_IDS.COMMENT_REPLY_RESOLVE}>
        {WINDOW_COPY.replyAndResolve}
      </DialogButton>
    ) : null,
    reply: (
      <DialogButton
        variant={ctx.replyIsPrimary && !resolveLeads ? 'primary' : 'secondary'}
        busy={working}
        // C-21: an empty reply is blocked – dimmed, and it says what is missing.
        blocked={hasText ? null : WINDOW_COPY.writeReplyFirst}
        title={`${REPLY_LABEL} (${saveShortcutLabel()})`}
        keyShortcut={saveShortcutAria()}
        onClick={() => void box.reply()}
        testId={TEST_IDS.COMMENT_REPLY}
      >
        {working ? COPY.saving : REPLY_LABEL}
      </DialogButton>
    )
  }
}
