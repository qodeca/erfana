// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Why HTML comment mode is unavailable for the page's file: read-only, or full at 500 comments.
 */
import { describe, expect, it } from 'vitest'
import type { CommentFileView } from '../../../../../../shared/ipc/comment-common-schema'
import { HTML_WORDS } from '../../../Comments/commentCopyWords'
import { pageBlockReason } from './usePreviewModeBlock'

const page = (over: Partial<CommentFileView>): CommentFileView => ({
  fileKey: 'k'.repeat(43),
  displayPath: 'index.html',
  filePath: '/p/index.html',
  frame: false,
  writable: true,
  threads: [],
  damaged: [],
  newer: [],
  ...over
})

const FULL = 'index.html has 500 comments, which is the limit. Delete resolved comments to add more.'

describe('pageBlockReason', () => {
  it('a writable page at 500 comments blocks Select mode with the "500 comments" sentence', () => {
    expect(pageBlockReason([page({ addRefusal: 'too-many-blocks' })])).toBe(FULL)
    expect(HTML_WORDS.modeUnavailable(FULL)).toBe(`Select mode is unavailable: ${FULL.replace(/\.$/, '')}.`)
  })

  it('a writable page below the cap, or one not listed yet, does not block', () => {
    expect(pageBlockReason([page({})])).toBeNull()
    expect(pageBlockReason([])).toBeNull()
    // Only the page's own file decides, not a frame's.
    expect(pageBlockReason([page({}), page({ frame: true, addRefusal: 'too-many-blocks' })])).toBeNull()
  })

  it('a read-only page blocks with its reason; the same sentence the menu shows', () => {
    expect(pageBlockReason([page({ writable: false, readOnlyReason: 'conflict-markers' })])).toBe(
      'index.html has two versions mixed together. Fix this first, or ask a developer to help.'
    )
    expect(pageBlockReason([page({ writable: false })])).toBe('index.html is read-only.')
  })
})
