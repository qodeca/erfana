// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { ErrorCode } from '../../../../shared/errors'
import type { CommentBulkResult } from '../../../../shared/ipc/comment-common-schema'
import { bulkOutcome, type BulkItem } from './commentBulk'
import { HTML_WORDS } from './commentCopyWords'

const KEY_A = 'a'.repeat(32)
const KEY_B = 'b'.repeat(32)

function item(fileKey: string, at: number, displayPath: string): BulkItem {
  return { fileKey, threadKey: `t${at}`, rawHash: 'h', displayPath, label: 'Paragraph', excerpt: 'Note' }
}

const ITEMS: readonly BulkItem[] = [item(KEY_A, 1, 'index.html'), item(KEY_A, 2, 'index.html'), item(KEY_B, 3, 'part.html')]

const outcome = (change: 'resolve' | 'deleteResolved', result: CommentBulkResult, items: readonly BulkItem[] = ITEMS) =>
  bulkOutcome(change, items.length, result, items, HTML_WORDS)

describe('bulkOutcome – the drawer results as toasts (#530 A24)', () => {
  it('T3: every comment resolved is a success toast', () => {
    const shown = outcome('resolve', { ok: true, files: [{ fileKey: KEY_A, ok: true, done: 2 }, { fileKey: KEY_B, ok: true, done: 1 }] })
    expect(shown).toEqual({ summary: { type: 'success', title: 'Comments resolved', message: 'Resolved 3 comments.' }, changed: null })
  })

  it('T5: every comment deleted is a success toast, singular for one', () => {
    const shown = outcome('deleteResolved', { ok: true, files: [{ fileKey: KEY_B, ok: true, done: 1 }] }, [ITEMS[2]])
    expect(shown.summary).toEqual({ type: 'success', title: 'Comments deleted', message: 'Deleted 1 comment.' })
  })

  it('T4: some resolved is a warning – how many, then why for the first file refused', () => {
    const shown = outcome('resolve', {
      ok: true,
      files: [
        { fileKey: KEY_A, ok: true, done: 2 },
        { fileKey: KEY_B, ok: false, code: ErrorCode.COMMENT_BLOCK_CHANGED, reason: 'block-changed' }
      ]
    })
    expect(shown.summary.type).toBe('warning')
    expect(shown.summary.title).toBe('Comments partly resolved')
    expect(shown.summary.message).toMatch(/^Resolved 2 of 3 comments\. .+/)
  })

  it('T4 for a delete names the delete', () => {
    const shown = outcome('deleteResolved', {
      ok: true,
      files: [
        { fileKey: KEY_A, ok: true, done: 2 },
        { fileKey: KEY_B, ok: false, code: ErrorCode.COMMENT_BLOCK_CHANGED }
      ]
    })
    expect(shown.summary).toMatchObject({ type: 'warning', title: 'Comments partly deleted' })
    expect(shown.summary.message).toMatch(/^Deleted 2 of 3 comments\. /)
  })

  it('none changed: an error with the reason only', () => {
    const shown = outcome('resolve', { ok: true, files: [{ fileKey: KEY_A, ok: false, code: ErrorCode.COMMENT_BLOCK_CHANGED }] }, ITEMS.slice(0, 2))
    expect(shown.summary.type).toBe('error')
    expect(shown.summary.title).toBe('Comments not resolved')
    expect(shown.summary.message).not.toMatch(/^Resolved/)
  })

  it('none changed yet because main is still saving: info, not an error – a later answer follows', () => {
    const shown = outcome('resolve', { ok: true, files: [{ fileKey: KEY_A, ok: false, code: ErrorCode.COMMENT_SAVE_PENDING }] }, ITEMS.slice(0, 2))
    expect(shown.summary.type).toBe('info')
  })

  it('a refused request is an error toast', () => {
    const shown = outcome('deleteResolved', { ok: false, code: ErrorCode.COMMENT_FILE_GONE })
    expect(shown.summary).toMatchObject({ type: 'error', title: 'Comments not deleted' })
    expect(shown.changed).toBeNull()
  })

  it('T15: a file that changed right after its write landed counts as done and gets its own info toast', () => {
    const shown = outcome('resolve', { ok: true, files: [{ fileKey: KEY_A, ok: true, done: 2, changedDuringSave: true }] }, ITEMS.slice(0, 2))
    expect(shown.summary).toEqual({ type: 'success', title: 'Comments resolved', message: 'Resolved 2 comments.' })
    expect(shown.changed).toEqual({
      fileKey: KEY_A,
      toast: { type: 'info', title: 'Comments saved', message: 'index.html changed during the save, so check the comment list.' }
    })
  })
})
