// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – the comment window, in both previews
 * (docs/designs/comments/html-preview-comments.md decision 4, §10.4, §10.7; R-003 –
 * R-008, R-013, R-018, R-019, R-022; spec 024 state table § 3; comments-v2
 * C-05, C-06, C-13, C-14, C-18, C-19, C-21, OD-05;
 * docs/designs/comments/comments-v2/window.html).
 *
 * ERFANA'S OWN WINDOW, and the one prompt and comment dialog (#530 slice 7,
 * § Dialogs): centred and modal in every tab – in the HTML Preview over a
 * still image of the page, which cannot see it, style it or type into it. The
 * frame is `CommentWindowShell`; the head – the action's title, the stepper
 * and the context box – is `CommentWindowHead`.
 *
 * Its three views, in the one window (no stacked dialog, nothing lost):
 *
 * 1. **Before your first comment** – the identity step, shown on the first
 *    comment or the first Reply, Resolve, Re-open or Mark resolved while the
 *    one-time privacy notice is unseen (also when the name is already set in
 *    Settings, then pre-filled – R-019), or when main says a name is needed.
 *    A thread write waits on it and then goes by itself (`useIdentityGate`).
 * 2. **New comment** – {@link NewCommentView}.
 * 3. **Comment thread** (also a damaged comment) – {@link ThreadsView},
 *    with the stepper (‹ 3 of 12 ›, Alt+F9 / Alt+Shift+F9, Resolve and next –
 *    C-13) and what happened to the file while it was open (`useThreadSession`:
 *    updated, removed, all done – C-14, W-03, W-04, W-11).
 *
 * Focus: one first-focus rule (`useWindowFirstFocus`), on open and on a step –
 * a new comment lands in the text field; a thread on Resolve when its state
 * makes that the main action and the button is there (S-03 – S-05) and the page
 * did not open it outside comment mode, else on the window title; on close it goes back to the opener.
 *
 * Esc and an outside click back out of the newest INNER step first – an
 * edit, a delete confirmation, the inline identity editor – keeping its typed
 * text; only with no step open do they close the window (M6). Failures are
 * spoken from an always-mounted assertive region INSIDE the window (H1); a
 * step is spoken from its polite one.
 *
 * A thread view closes itself when the threads it names are gone before it
 * showed them, or after a delete made here – on a list read after the one it
 * opened with (`listAfter`). Removed outside Erfana while shown, it stays,
 * read-only (W-04).
 *
 * A thread write answered "still saving" (`COMMENT_SAVE_PENDING`) is tracked
 * in `commentPendingWrites` until main says how it ended.
 *
 * @module HtmlPreviewPanel/comments/CommentWindow
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type {
  CommentSaveRequest,
  CommentSaveResult,
  CommentThreadView
} from '../../../../shared/ipc/preview-comment-schema'
import type { CommentIdentitySettings } from '../../../../shared/ipc/global-settings-schema'
import { ErrorCode } from '../../../../shared/errors'
import type { AnchorSelection } from '../../../../shared/comments/anchorSel'
import type { CommentListState } from '../../stores/usePreviewCommentStore'
import { COPY, type SaveFailureCopy } from './commentCopy'
import { useCommentWords } from './commentWords'
import { visibleString } from './commentFormat'
import { CommentStepsContext, replyDraftKey, useLiveText, type CommentSteps } from './commentLive'
import {
  isCommentWritePending,
  onCommentWriteSettled,
  reasonOf,
  trackCommentWrite,
  writeKeyOf
} from './commentPendingWrites'
import type { IdentityFormData } from './commentSchemas'
import { CommentStepper, stepKeyOf } from './CommentStepper'
import { useDrawerFilter } from './commentDrawerFilter'
import { useWindowStepTarget } from './commentStepKeys'
import { useWindowDismiss } from './commentWindowDismiss'
import { WINDOW_COPY, editWordsNotice, unsavedElsewhereText, windowRefusal } from './commentWindowCopy'
import { headingOf } from './commentWindowHeading'
import { stepPosition, withResolved } from './commentWindowStates'
import type { CommentWindowPage, CommentWindowRequest } from './commentWindowTypes'
import { CommentWindowShell } from './CommentWindowShell'
import { CommentWindowHead } from './CommentWindowHead'
import type { ContextPicture } from '../Dialog/ContextBox'
import { BlockPicture } from './overlay/blockPicture'
import { IdentityStep } from './IdentityStep'
import { NewCommentView } from './NewCommentView'
import { ThreadsView, ThreadsWaiting } from './ThreadsView'
import { identityMissing, useIdentityGate } from './useIdentityGate'
import { useThreadSession } from './useThreadSession'
import { useWindowFirstFocus } from './useWindowFirstFocus'
import { useWindowPause } from './useWindowPause'
import './CommentWindow.css'
import { TEST_IDS } from '../../constants/testids'

/**
 * The context box's picture: the host's own (the browser's capture crop), else
 * a copy of the rendered target where the preview draws it (Markdown), else
 * the Select menu's thumbnail (HTML), else none.
 */
function pictureOf(element: HTMLElement | null, request: CommentWindowRequest, own: ContextPicture | null | undefined): ContextPicture | null {
  if (own !== undefined && own !== null) return own
  if (element !== null) return { kind: 'node', node: <BlockPicture source={element} /> }
  return request.thumbnail === undefined ? null : { kind: 'image', src: request.thumbnail }
}

/** Props for {@link CommentWindow}. */
export interface CommentWindowProps {
  readonly request: CommentWindowRequest
  /** The tab's list (threads view). */
  readonly list: CommentListState
  readonly identity: CommentIdentitySettings | null
  /** Thread keys main reported as not rendered right now. */
  readonly notVisible: readonly string[]
  /** Injected clock (R-016); `new Date()` by default. */
  readonly now?: () => Date
  readonly locale?: string
  /**
   * Close, keeping any typed draft; the caller returns focus – unless
   * `returnFocus` is `false` ("Go to tab" moves focus to the editor itself).
   */
  readonly onClose: (returnFocus?: boolean) => void
  readonly onSaveIdentity: (identity: IdentityFormData) => Promise<boolean>
  /** Write; with a new comment, `sel` carries the chosen words (024-FR-004) – a preview that offers none ignores it. */
  readonly onSave: (request: CommentSaveRequest, sel?: AnchorSelection) => Promise<CommentSaveResult>
  /** A write landed: announce it and refresh the list. */
  readonly onWritten: (request: CommentSaveRequest, file: string) => void
  /** Refresh the list (a refusal that means the list is stale). */
  readonly onRefresh: () => void
  /** "Pick again" after a moved or expired draft (the text is carried to the next window – C-14.1). */
  readonly onPickAgain: () => void
  readonly onOpenInSource: (filePath: string, line: number) => void
  readonly onCopyRaw: (text: string) => void
  /** The host's own words for a pause (Markdown, 024-FR-015): writes are off and this says why. */
  readonly pausedText?: string | null
  /** The way to unsaved edits when "Go to tab" is not it (Markdown: this panel's own editor view). */
  readonly onGoToUnsaved?: () => void
  /** A renderer-drawn preview's page: the target the context box pictures, and where focus goes home on close. */
  readonly page?: CommentWindowPage
  /** A step reached this thread (C-13): show its target. */
  readonly onReveal?: (threadKey: string) => void
  /** "Comment on the whole {parent}" after a render-check refusal (W-07): open the window on the parent. */
  readonly onRetarget?: (request: Extract<CommentWindowRequest, { kind: 'new' }>) => void
  /** The panel's drawer `id`: the stepper steps within that drawer's current filter (C-13); Open when absent or shut. */
  readonly drawerId?: string
  /** The host's own picture of the target – the browser's crop of its capture (#530 slice 13) – for the context box. */
  readonly picture?: ContextPicture | null
}

/**
 * The comment window.
 *
 * @param props - {@link CommentWindowProps}
 * @returns The window.
 *
 * @example
 * ```tsx
 * {request && (
 *   <CommentWindow request={request} list={list} identity={identity} notVisible={[]}
 *     onClose={close} onSave={commentGateway.save} … />
 * )}
 * ```
 */
export function CommentWindow(props: CommentWindowProps): React.JSX.Element {
  const { request, list, identity } = props
  const titleId = useId()
  const noticeId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const leadRef = useRef<HTMLButtonElement>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  const [identityAsked, setIdentityAsked] = useState(false)
  const [failure, setFailure] = useState<SaveFailureCopy | null>(null)
  const [alertText, alert] = useLiveText()
  const [politeText, announce] = useLiveText()
  // Open inner steps, newest last: Esc and an outside click cancel the top one.
  const steps = useRef<Array<() => void>>([])
  const register = useCallback((cancel: () => void) => {
    steps.current.push(cancel)
    return () => {
      steps.current = steps.current.filter(step => step !== cancel)
    }
  }, [])
  const stepsValue = useMemo<CommentSteps>(() => ({ register, alert }), [register, alert])
  const [now] = useState(() => (props.now ?? (() => new Date()))())

  const gate = useIdentityGate(identity, register)
  const { ready: identityReady, ask: askIdentity, restoreFocus: restoreGateFocus } = gate
  const needsIdentity = request.kind === 'new' ? identityAsked || identityMissing(identity) : gate.open
  const view: 'identity' | 'new' | 'threads' = needsIdentity ? 'identity' : request.kind
  const firstFocusRef = useWindowFirstFocus(view, leadRef, titleRef, textareaRef, request.kind === 'threads' && request.outsideMode === true)

  const stepFilter = useDrawerFilter(props.drawerId)
  const session = useThreadSession(request, list, stepFilter)
  const selection = request.kind === 'threads' ? session.selection : null
  const waiting = request.kind === 'threads' && session.waiting
  // Before any memoized callback: the compiler takes these calls as possible changes to `selection`.
  const words = useCommentWords()
  const pause = useWindowPause(selection?.file.filePath ?? null, visibleString(selection?.file.displayPath ?? ''), props.pausedText ?? null, firstFocusRef, () => props.onClose(false), props.onGoToUnsaved)
  const heading = headingOf(request, selection, words)
  const notVisible = useMemo(() => new Set(props.notVisible), [props.notVisible])
  const shownThread = selection?.threads[0]

  const { onClose } = props
  const dismiss = useCallback(() => {
    const top = steps.current[steps.current.length - 1]
    if (top) top()
    else onClose()
  }, [onClose])
  useWindowDismiss(props.drawerId ?? request.panelId, dismiss)
  // Gone before it was shown, or deleted from here: nothing left to show (M2).
  const { gone } = session
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  // Focus moves into the field when the identity step hands over.
  const previousView = useRef(view)
  useEffect(() => {
    if (previousView.current === 'identity' && view === 'new') textareaRef.current?.focus()
    if (previousView.current === 'identity' && view === 'threads') restoreGateFocus(firstFocusRef.current)
    previousView.current = view
  }, [view, restoreGateFocus, firstFocusRef])

  const { onRefresh } = props
  // Shown in banners and alerts through `visibleString`: bidi and invisible characters as tokens (S-L-B).
  const displayPath = selection?.file.displayPath ?? ''
  const targetTag = shownThread
  const pauseText = pause.text
  /** A write that did not land – refused, or still being written: say why and what next (C-19). */
  const refused = useCallback(
    (code: string, reason?: string, op?: CommentSaveRequest['op']) => {
      const file = visibleString(displayPath)
      // W-05: the thread changed under a reply – it is updated above, and the reply is still there.
      const copy: SaveFailureCopy =
        code === ErrorCode.COMMENT_BLOCK_CHANGED && op === 'reply'
          ? { text: WINDOW_COPY.blockChangedReply(file), action: 'banner' }
          : windowRefusal(words, code, file, targetTag, reason)
      if (copy.action === 'identity') {
        void askIdentity()
        return
      }
      // A tab here: the pause already says it, with its buttons. No tab here: one sentence, no dead buttons (P-F02).
      if (copy.action === 'unsaved' && pauseText !== null) return
      const shown = copy.action === 'unsaved' ? { text: unsavedElsewhereText(words, file), action: 'banner' as const } : copy
      setFailure(shown)
      alert(shown.text)
      // The list is stale: read it again so the next try uses fresh hashes.
      if (code === ErrorCode.COMMENT_BLOCK_CHANGED || code === ErrorCode.COMMENT_KEY_INVALID) onRefresh()
    },
    [displayPath, alert, onRefresh, words, targetTag, askIdentity, pauseText]
  )

  const { noteWrite, noteRefused } = session
  const attempt = useCallback(
    async (save: CommentSaveRequest): Promise<boolean | 'identity'> => {
      // Still being written: a second write on the thread would only collide with it.
      if (isCommentWritePending(save.panelId, writeKeyOf(save), true)) {
        refused(ErrorCode.COMMENT_SAVE_PENDING)
        return false
      }
      setFailure(null)
      noteWrite(save)
      const file = visibleString(displayPath)
      const draftKey = save.op === 'reply' ? replyDraftKey(save.panelId, save.fileKey, save.threadKey) : undefined
      const write = trackCommentWrite(save, { file, ...(draftKey === undefined ? {} : { draftKey }) })
      const result = await props.onSave(save)
      write.answered(result)
      if (result.ok) {
        props.onWritten(save, file)
        // C-07 (D-16): the edit landed without its words – the banner and the polite region say so.
        const kept = editWordsNotice(words, save, result, selection?.threads ?? [])
        if (kept !== null) setFailure(kept)
        if (kept !== null) announce(kept.text)
        return true
      }
      noteRefused(save)
      if (result.code === ErrorCode.COMMENT_IDENTITY_REQUIRED) return 'identity'
      refused(result.code, result.reason, save.op)
      return false
    },
    [props, displayPath, refused, noteWrite, noteRefused, words, selection, announce]
  )
  const run = useCallback(
    async (save: CommentSaveRequest): Promise<boolean> => {
      if (!(await identityReady(save))) return false
      for (;;) {
        const outcome = await attempt(save)
        if (outcome !== 'identity') return outcome
        // Main still wants a name (it was changed elsewhere): ask, then send it again.
        if (!(await askIdentity())) return false
      }
    },
    [attempt, identityReady, askIdentity]
  )

  // A write answered "still saving" settled: landed clears the banner (the
  // panel announces it and main re-lists); refused says why.
  const shownKeys = request.kind === 'threads' ? (selection?.threads.map(t => t.threadKey) ?? []).join('\n') : ''
  useEffect(() => {
    if (shownKeys === '') return undefined
    const keys = new Set(shownKeys.split('\n'))
    return onCommentWriteSettled(settled => {
      const { event, request: save } = settled
      if (save.panelId !== request.panelId || !keys.has(writeKeyOf(save))) return
      if (event.ok) setFailure(current => (current?.action === 'pending' ? null : current))
      else refused(event.code ?? ErrorCode.COMMENT_WRITE_FAILED, reasonOf(settled))
    })
  }, [shownKeys, request.panelId, refused])

  // ---- stepping (C-13) ----
  const [stepped, setStepped] = useState(0)
  const { goTo } = session
  const { onReveal } = props
  const stepTo = useCallback(
    (threadKey: string, resolved?: string) => {
      const file = selection?.file
      const target = file?.threads.find(t => t.threadKey === threadKey)
      const at = file === undefined ? null : stepPosition(withResolved(file, resolved), [threadKey], stepFilter)
      goTo(threadKey)
      setFailure(null)
      setStepped(n => n + 1)
      onReveal?.(threadKey)
      if (target !== undefined && at !== null) {
        announce(WINDOW_COPY.stepAnnounce(at.at, at.of, words.noun(target), target.line))
      }
    },
    [selection, goTo, onReveal, announce, words, stepFilter]
  )
  // A step lands where opening on that thread would.
  useEffect(() => {
    if (stepped > 0) firstFocusRef.current?.focus()
  }, [stepped, firstFocusRef])
  // W-11: Cancel takes focus once every comment is resolved (T6 says so as a toast).
  useEffect(() => {
    if (session.allDone) leadRef.current?.focus()
  }, [session.allDone])

  const resolveAndNext = useCallback(
    (thread: CommentThreadView) => {
      const next = session.step?.next ?? null
      const save: CommentSaveRequest = {
        panelId: request.panelId,
        fileKey: selection?.file.fileKey ?? '',
        threadKey: thread.threadKey,
        rawHash: thread.rawHash,
        op: 'setStatus',
        status: 'resolved'
      }
      void run(save).then(ok => {
        if (ok && next !== null) stepTo(next, thread.threadKey) // counted as resolved: the file view lists it open until the re-list
      })
    },
    [session.step, request.panelId, selection, run, stepTo]
  )
  const { step } = session
  // C-13: a step key the host still receives (Alt+F9 / Alt+Shift+F9) steps this window too – only a threads view, and only when it stepped.
  const stepFromPreview = useCallback(
    (key: 'next' | 'previous') => {
      const target = (key === 'next' ? step?.next : step?.previous) ?? null
      if (target !== null) stepTo(target)
      return target !== null
    },
    [step, stepTo]
  )
  useWindowStepTarget(props.drawerId ?? request.panelId, request.kind === 'threads' ? shownThread?.threadKey : undefined, view === 'threads' ? stepFromPreview : undefined)
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const key = stepKeyOf(event.nativeEvent)
    if (key === null) return
    event.preventDefault()
    const target = view === 'threads' ? ((key === 'next' ? step?.next : step?.previous) ?? null) : null
    if (target === null) announce(WINDOW_COPY.noStepTarget) // K-26
    else stepTo(target)
  }

  const pageTarget = props.page?.target?.(request.kind === 'threads' ? (shownThread?.threadKey ?? null) : null) ?? null
  const count = request.kind === 'threads' && selection !== null ? selection.threads.reduce((n, thread) => n + thread.messages.length, 0) : null

  return (
    <CommentWindowShell
      titleId={titleId}
      describedBy={view === 'identity' ? noticeId : undefined}
      initialFocusRef={firstFocusRef}
      focusKey={`${view}:${waiting}`}
      onDismiss={dismiss}
      windowRef={windowRef}
      home={props.page?.home}
      onKeyDown={onKeyDown}
      view={view}
    >
      <CommentStepsContext.Provider value={stepsValue}>
        {/* Always mounted, empty until a failure: see the module comment. */}
        <p className="erf-comment-sr" aria-live="assertive" data-testid={TEST_IDS.COMMENT_WINDOW_ALERT}>
          {alertText}
        </p>
        <p className="erf-comment-sr" aria-live="polite" data-testid={TEST_IDS.COMMENT_WINDOW_POLITE}>
          {politeText}
        </p>
        <CommentWindowHead
          kind={request.kind}
          identityStep={view === 'identity'}
          titleId={titleId}
          titleRef={titleRef}
          heading={heading}
          picture={pictureOf(pageTarget, request, props.picture)}
          count={count}
          stepper={view === 'threads' && step !== null ? <CommentStepper step={step} onStep={stepTo} /> : undefined}
          onClose={() => props.onClose()}
        />
        {view === 'identity' && (
          <IdentityStep
            noticeId={noticeId}
            initialName={identity?.authorName ?? ''}
            initialEmail={identity?.authorEmail ?? ''}
            onCancel={() => (gate.open ? gate.cancel() : props.onClose())}
            onSubmit={async data => {
              const ok = await props.onSaveIdentity(data)
              if (ok) setIdentityAsked(false)
              if (ok) gate.answered()
              return ok
            }}
          />
        )}
        {view === 'new' && request.kind === 'new' && (
          <NewCommentView
            request={request}
            authorName={identity?.authorName ?? ''}
            authorEmail={identity?.authorEmail ?? ''}
            textareaRef={textareaRef}
            onSave={(text, sel) => {
              const add = { panelId: request.panelId, op: 'add' as const, draftToken: request.draftToken, text }
              // A comment on the whole target sends the shipped one-argument call.
              return sel === undefined ? props.onSave(add) : props.onSave(add, sel)
            }}
            onSaveIdentity={props.onSaveIdentity}
            onIdentityRequired={() => setIdentityAsked(true)}
            onSaved={() =>
              props.onWritten({ panelId: request.panelId, op: 'add', draftToken: request.draftToken, text: '' }, request.file.displayPath)
            }
            onCancel={() => props.onClose()}
            onLeave={() => props.onClose(false)}
            onPickAgain={props.onPickAgain}
            onRetarget={props.onRetarget === undefined ? undefined : () => props.onRetarget?.(request)}
            onRefresh={props.onRefresh}
          />
        )}
        {request.kind === 'threads' && selection !== null && !waiting && (
          // Kept mounted under the identity step: the write that waits on it still owns its text and focus.
          <div className="erf-comment-window__threads" hidden={view === 'identity'}>
          <ThreadsView
            selection={selection}
            panelId={request.panelId}
            notVisible={notVisible}
            now={now}
            locale={props.locale}
            run={run}
            failure={failure}
            onCopy={props.onCopyRaw}
            onOpenInSource={line => props.onOpenInSource(selection.file.filePath, line)}
            onClose={() => props.onClose()}
            pausedText={pause.text}
            unsaved={pause.unsaved}
            session={session}
            onResolveAndNext={resolveAndNext}
            leadRef={leadRef}
          />
          </div>
        )}
        {view === 'threads' && waiting && (
          <ThreadsWaiting failedFile={list.status === 'error' ? (request.file?.displayPath ?? COPY.thisFile) : null} onRetry={props.onRefresh} />
        )}
      </CommentStepsContext.Provider>
    </CommentWindowShell>
  )
}
