// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comments – what the drawer's bulk actions cover, in both previews
 * (spec 024 024-FR-028, state table § 2; plan step 13), and their words.
 *
 * - **Resolve all changed comments**: the open comments in Changed or Words
 *   changed (S-03, S-04) – never a plain open or a Not found one.
 * - **Delete all resolved comments** (owner decision, 2026-11-01): the resolved
 *   comments (S-06). There is deliberately no "remove all comments".
 *
 * A file that cannot be written gives no item: the action is not offered for it.
 *
 * @module components/Comments/commentBulk
 */
import { ErrorCode } from '../../../../shared/errors'
import type { CommentBulkChange, CommentBulkRequest, CommentBulkResult, CommentBulkSettled, CommentFileView, CommentThreadView } from '../../../../shared/ipc/comment-common-schema'
import type { CommentWords } from './commentCopyWords'

/** One comment a bulk action will change, as the review shows it. */
export interface BulkItem {
  readonly fileKey: string
  readonly threadKey: string
  readonly rawHash: string
  readonly displayPath: string
  readonly label: string
  /** The first message. */
  readonly excerpt: string
  /** What changed under it (a resolve only); `now` absent when no words are found. */
  readonly change?: NonNullable<CommentThreadView['change']>
}

const COVERS: Readonly<Record<CommentBulkChange, (thread: CommentThreadView) => boolean>> = {
  resolve: thread => thread.status === 'open' && thread.attached && thread.change !== undefined,
  deleteResolved: thread => thread.status === 'resolved'
}

/**
 * The comments `change` covers, in file order.
 *
 * @param files - Main's list.
 * @param change - The action.
 * @param words - The preview's words, for the labels.
 * @returns The items; none in a file that cannot be written.
 */
export function bulkItems(files: readonly CommentFileView[], change: CommentBulkChange, words: CommentWords): readonly BulkItem[] {
  const items: BulkItem[] = []
  for (const file of files) {
    if (!file.writable) continue
    for (const thread of file.threads) {
      if (!COVERS[change](thread)) continue
      items.push({
        fileKey: file.fileKey,
        threadKey: thread.threadKey,
        rawHash: thread.rawHash,
        displayPath: file.displayPath,
        label: words.label(thread),
        excerpt: thread.messages[0]?.text ?? '',
        ...(change === 'resolve' && thread.change !== undefined ? { change: thread.change } : {})
      })
    }
  }
  return items
}

/**
 * The files part of a bulk request: one entry per file, so one write per file.
 *
 * @param items - What the review showed.
 * @returns The request's `files`.
 */
export function bulkFiles(items: readonly BulkItem[]): CommentBulkRequest['files'] {
  const files = new Map<string, { threadKey: string; rawHash: string }[]>()
  for (const { fileKey, threadKey, rawHash } of items) {
    const threads = files.get(fileKey) ?? []
    threads.push({ threadKey, rawHash })
    files.set(fileKey, threads)
  }
  return [...files].map(([fileKey, threads]) => ({ fileKey, threads }))
}

const comments = (count: number): string => `${count} ${count === 1 ? 'comment' : 'comments'}`

/** What one bulk action's words hold: the bar, the review, and the toasts after it (#530 T3–T5). */
interface BulkWords {
  readonly action: string
  readonly title: (n: number) => string
  readonly note: string
  readonly confirm: (n: number) => string
  readonly done: (n: number) => string
  readonly some: (done: number, all: number) => string
  /** Toast title: every comment changed (T3, T5). */
  readonly doneTitle: string
  /** Toast title: some changed, some refused (T4). */
  readonly someTitle: string
  /** Toast title: none changed. */
  readonly noneTitle: string
}

/** The drawer's and the review's words, per action. */
export const BULK_COPY: Readonly<Record<CommentBulkChange, BulkWords>> = {
  resolve: {
    action: 'Resolve all changed comments',
    title: n => `Resolve ${comments(n)}?`,
    note: 'Check what changed first. Each comment is marked resolved with your name.',
    confirm: n => `Resolve ${comments(n)}`,
    done: n => `Resolved ${comments(n)}.`,
    some: (done, all) => `Resolved ${done} of ${comments(all)}.`,
    doneTitle: 'Comments resolved',
    someTitle: 'Comments partly resolved',
    noneTitle: 'Comments not resolved'
  },
  deleteResolved: {
    action: 'Delete all resolved comments',
    title: n => `Delete ${comments(n)}?`,
    note: "These comments leave the file. This can't be undone.",
    confirm: n => `Delete ${comments(n)}`,
    done: n => `Deleted ${comments(n)}.`,
    some: (done, all) => `Deleted ${done} of ${comments(all)}.`,
    doneTitle: 'Comments deleted',
    someTitle: 'Comments partly deleted',
    noneTitle: 'Comments not deleted'
  }
}

/** Toast title for a file that changed right after its write landed (T15). */
export const BULK_CHANGED_TITLE = 'Comments saved'

/** A file's write landed, and the file then changed by someone else (L-1): the comments did change, so this is a note, not a failure. */
const changedAfterwards = (file: string): string => `${file} changed during the save, so check the comment list.`

/**
 * The answer, once main said how a file answered "still saving" ended (L-2).
 *
 * @param result - The answer so far.
 * @param event - Main's event; one for no pending file changes nothing.
 * @param items - What the review showed, for how many comments a landed file holds.
 * @returns The answer with that file's ending in it.
 */
export function settleBulkFile(result: CommentBulkResult, event: CommentBulkSettled, items: readonly BulkItem[]): CommentBulkResult {
  if (!result.ok) return result
  const { fileKey, ok, changedDuringSave, code, reason } = event
  const files = result.files.map(file => {
    if (file.fileKey !== fileKey || file.ok || file.code !== ErrorCode.COMMENT_SAVE_PENDING) return file
    if (!ok) return { fileKey, ok: false as const, code: code ?? ErrorCode.COMMENT_WRITE_FAILED, ...(reason === undefined ? {} : { reason }) }
    const done = items.filter(item => item.fileKey === fileKey).length
    return { fileKey, ok: true as const, done, ...(changedDuringSave === true ? { changedDuringSave } : {}) }
  })
  return { ok: true, files }
}

/** One toast a bulk action raises (#530 A24: the drawer keeps only its list). */
export interface BulkToast {
  readonly type: 'success' | 'warning' | 'error' | 'info'
  readonly title: string
  readonly message: string
}

/** The toasts after a bulk action. */
export interface BulkOutcome {
  /** How many changed and, for the first file refused, why (T3, T4, T5). */
  readonly summary: BulkToast
  /** A file whose write landed and which then changed (T15), or `null`. */
  readonly changed: { readonly fileKey: string; readonly toast: BulkToast } | null
}

/**
 * What a bulk action's answer means to the reader, as toasts. Files that were
 * refused wrote nothing, so their comments are all still there; one that
 * changed right after its write landed counts as done, with its own info toast.
 *
 * Every comment changed: success (T3 resolve, T5 delete). Some: warning, how
 * many then why (T4). None: an error with the reason – or info while the only
 * refusal is a write main is still finishing ("still saving"), which ends in a
 * later answer of its own.
 *
 * @param change - The action.
 * @param all - How many comments were asked for.
 * @param result - Main's answer.
 * @param items - What the review showed.
 * @param words - The preview's words, for the reason.
 * @returns The summary toast and, when a file changed during its save, the T15 toast.
 */
export function bulkOutcome(change: CommentBulkChange, all: number, result: CommentBulkResult, items: readonly BulkItem[], words: CommentWords): BulkOutcome {
  const copy = BULK_COPY[change]
  const pathOf = (fileKey: string): string => items.find(item => item.fileKey === fileKey)?.displayPath ?? ''
  if (!result.ok) {
    const why = words.saveFailure(result.code, pathOf(items[0]?.fileKey ?? ''), undefined, result.reason).text
    return { summary: { type: 'error', title: copy.noneTitle, message: why }, changed: null }
  }
  const done = result.files.reduce((total, file) => total + (file.ok ? file.done : 0), 0)
  const refused = result.files.find(file => !file.ok)
  const landedChanged = result.files.find(file => file.ok && file.changedDuringSave === true)
  const changed =
    landedChanged === undefined
      ? null
      : { fileKey: landedChanged.fileKey, toast: { type: 'info' as const, title: BULK_CHANGED_TITLE, message: changedAfterwards(pathOf(landedChanged.fileKey)) } }
  if (refused === undefined || refused.ok) return { summary: { type: 'success', title: copy.doneTitle, message: copy.done(done) }, changed }
  const why = words.saveFailure(refused.code, pathOf(refused.fileKey), undefined, refused.reason).text
  if (done > 0) return { summary: { type: 'warning', title: copy.someTitle, message: `${copy.some(done, all)} ${why}` }, changed }
  const pending = refused.code === ErrorCode.COMMENT_SAVE_PENDING
  return { summary: { type: pending ? 'info' : 'error', title: copy.noneTitle, message: why }, changed }
}
