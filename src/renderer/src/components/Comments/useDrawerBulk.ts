// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The drawer's bulk actions, in both previews (spec 024 024-FR-028, plan step
 * 13). The steps are the same whichever action runs: the person opens the
 * review from the drawer's button, reads the list, and confirms – nothing else
 * reaches `onBulk`: no menu, key or file content starts one. The list is
 * derived from main's list on every render, so what is confirmed is what is
 * shown, and a re-list that empties it ends the review.
 *
 * A resolve writes the reader's name, so it stops at the identity step first
 * (024-FR-022); Cancel there goes back to the review. Focus goes to Cancel
 * when the review opens, and back to the drawer when it ends.
 *
 * How a run ended is a toast, never a note in the drawer (#530 A24, T3–T5,
 * T15): the drawer keeps only its list, and the toast stack's own polite and
 * alert regions speak it. A file answered "still saving" goes on in main; when
 * main says how it ended (security review L-2) a new toast follows, so a late
 * refusal reaches the reader whether or not the drawer is still open.
 *
 * @module components/Comments/useDrawerBulk
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { showGlobalToast } from '../Toast/toastService'
import type { CommentBulkChange, CommentBulkRequest, CommentBulkResult, CommentBulkSettled } from '../../../../shared/ipc/comment-common-schema'
import type { CommentIdentitySettings } from '../../../../shared/ipc/global-settings-schema'
import { useCommentDirtyGuard } from '../../hooks/useCommentDirtyGuard'
import { useLatestRef } from '../../hooks/useLatestRef'
import { checkSourceTabs } from '../../services/comments/sourceTabCheck'
import type { CommentListState } from '../../stores/usePreviewCommentStore'
import { bulkFiles, bulkItems, bulkOutcome, settleBulkFile, type BulkItem, type BulkToast } from './commentBulk'
import { MD_SURFACE_COPY } from './commentCopyWords'
import type { DrawerFilter } from './commentRows'
import type { IdentityFormData } from './commentSchemas'
import { useCommentWords } from './commentWords'
import { identityMissing } from './useIdentityGate'

/** What a host gives the drawer's bulk actions. */
export interface DrawerBulkHost {
  /** Run one action: one write per file, in main. */
  readonly run: (request: Omit<CommentBulkRequest, 'panelId'>) => Promise<CommentBulkResult>
  /** Hear how a file answered "still saving" ended, for this panel; answers the way to stop. */
  readonly onSettled: (listener: (event: CommentBulkSettled) => void) => () => void
  readonly identity: CommentIdentitySettings | null
  readonly onSaveIdentity: (identity: IdentityFormData) => Promise<boolean>
}

/** What the bar and the review read. */
export interface DrawerBulk {
  /** The action this filter offers, or `null`. */
  readonly offered: CommentBulkChange | null
  /** Why it is held back: the unsaved-edits sentence. */
  readonly paused: string | null
  readonly review: { readonly change: CommentBulkChange; readonly items: readonly BulkItem[]; readonly askName: boolean } | null
  readonly busy: boolean
  readonly identity: CommentIdentitySettings | null
  readonly actionRef: React.RefObject<HTMLButtonElement>
  readonly cancelRef: React.RefObject<HTMLButtonElement>
  open(change: CommentBulkChange): void
  cancel(): void
  confirm(): void
  saveIdentity(identity: IdentityFormData): Promise<boolean>
}

/** Raises one bulk toast in the app's stack (bottom left). */
const toast = (shown: BulkToast): void => showGlobalToast(shown)

const FILTER_ACTION: Readonly<Partial<Record<DrawerFilter, CommentBulkChange>>> = { open: 'resolve', resolved: 'deleteResolved' }

/**
 * @param list - The drawer's list.
 * @param filter - The drawer's filter: Open offers the resolve, Resolved the delete.
 * @param host - The host's half; none: no bulk action.
 * @param relist - Read the list again after a run.
 * @param focusHome - Takes focus when the action's button is gone after a run.
 * @returns {@link DrawerBulk}
 */
export function useDrawerBulk(list: CommentListState, filter: DrawerFilter, host: DrawerBulkHost | undefined, relist: () => void, focusHome: () => void): DrawerBulk {
  const words = useCommentWords()
  const [step, setStep] = useState<{ readonly change: CommentBulkChange; readonly askName: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  /** The last run, as main has answered for it so far: a late ending updates it and toasts again. */
  const lastRunRef = useRef<{ readonly change: CommentBulkChange; readonly items: readonly BulkItem[]; readonly result: CommentBulkResult } | null>(null)
  const wordsRef = useLatestRef(words)
  const actionRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const files = useMemo(() => (list.status === 'ready' ? list.files : []), [list])
  const first = files[0] ?? null
  const guard = useCommentDirtyGuard(first?.filePath ?? null)
  const paused = guard.state === 'clean' ? null : MD_SURFACE_COPY.paused(first?.displayPath ?? '')

  const change = FILTER_ACTION[filter]
  const offeredItems = useMemo(() => (change === undefined ? [] : bulkItems(files, change, words)), [files, change, words])
  const offered = host !== undefined && change !== undefined && offeredItems.length > 0 ? change : null

  const reviewItems = useMemo(() => (step === null ? [] : bulkItems(files, step.change, words)), [files, step, words])
  const review = step !== null && reviewItems.length > 0 && paused === null ? { ...step, items: reviewItems } : null

  /**
   * The path of every file a run wrote, by its key. The list may show other files by the time a
   * write ends, and `lastRunRef` is empty once the review is opened again.
   */
  const writtenPathsRef = useRef(new Map<string, string>())
  /** Writes ended: the files' source code tabs and the list both show the text from before them. */
  const readAgain = useCallback(
    (fileKeys: Iterable<string>) => {
      for (const fileKey of fileKeys) {
        const filePath = writtenPathsRef.current.get(fileKey)
        if (filePath !== undefined) checkSourceTabs(filePath)
      }
      relist()
    },
    [relist]
  )

  const onSettled = host?.onSettled
  useEffect(
    () =>
      onSettled?.(event => {
        const last = lastRunRef.current
        if (last !== null) {
          const next = { ...last, result: settleBulkFile(last.result, event, last.items) }
          lastRunRef.current = next
          const outcome = bulkOutcome(next.change, next.items.length, next.result, next.items, wordsRef.current)
          toast(outcome.summary)
          // The changed-file note only for the file that just ended, so an earlier one is not repeated.
          if (outcome.changed !== null && outcome.changed.fileKey === event.fileKey) toast(outcome.changed.toast)
        }
        readAgain([event.fileKey])
      }),
    [onSettled, readAgain, wordsRef]
  )

  const reviewing = review !== null && !review.askName
  useEffect(() => {
    if (reviewing) cancelRef.current?.focus()
  }, [reviewing])

  const backToDrawer = (): void => {
    setStep(null)
    // The list comes back in the next render; the action's button may go with the comments.
    requestAnimationFrame(() => {
      if (actionRef.current === null) focusHome()
      else actionRef.current.focus()
    })
  }

  const run = async (): Promise<void> => {
    if (review === null || host === undefined) return
    setBusy(true)
    const { items, change: running } = review
    const request = bulkFiles(items)
    const runKeys = new Set(request.map(file => file.fileKey))
    for (const file of files) if (runKeys.has(file.fileKey)) writtenPathsRef.current.set(file.fileKey, file.filePath)
    const result = await host.run({ change: running, files: request })
    setBusy(false)
    lastRunRef.current = { change: running, items, result }
    const outcome = bulkOutcome(running, items.length, result, items, words)
    toast(outcome.summary)
    if (outcome.changed !== null) toast(outcome.changed.toast)
    backToDrawer()
    readAgain(runKeys)
  }

  return {
    offered,
    paused: offered === null ? null : paused,
    review,
    busy,
    identity: host?.identity ?? null,
    actionRef,
    cancelRef,
    open: next => {
      lastRunRef.current = null
      setStep({ change: next, askName: false })
    },
    cancel: () => {
      if (busy) return
      if (step?.askName === true) setStep({ ...step, askName: false })
      else backToDrawer()
    },
    confirm: () => {
      if (busy || review === null) return
      if (review.change === 'resolve' && identityMissing(host?.identity ?? null)) setStep({ change: review.change, askName: true })
      else void run()
    },
    saveIdentity: async identity => {
      const saved = (await host?.onSaveIdentity(identity)) ?? false
      if (saved) await run()
      return saved
    }
  }
}
