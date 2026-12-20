// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the panel does when a write answered "still saving" settles
 * (docs/designs/comments/html-preview-comments.md §19 "Save pending settles"; review
 * finding H1).
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../../shared/errors'
import type { CommentSaveRequest } from '../../../../shared/ipc/preview-comment-schema'
import {
  DRAFT_TOKEN,
  installCommentsBridge,
  newRequest,
  threadsRequest,
  type FakeCommentsBridge
} from '../Panels/HtmlPreviewPanel/comments/__test-helpers__/commentTestKit'
import { resetCommentPendingWrites, trackCommentWrite } from './commentPendingWrites'
import { draftKeyOf, type CommentWindowRequest } from './commentWindowTypes'
import { useCommentSettleNotices } from './useCommentSettleNotices'

const PANEL = 'preview-index'
const PENDING = { ok: false as const, code: ErrorCode.COMMENT_SAVE_PENDING }
const ADD: CommentSaveRequest = { panelId: PANEL, op: 'add', draftToken: DRAFT_TOKEN, text: 'Hi' }
const RESOLVE: CommentSaveRequest = { panelId: PANEL, op: 'setStatus', status: 'resolved', fileKey: 'f1', threadKey: 't1', rawHash: 'a'.repeat(64) }

describe('useCommentSettleNotices', () => {
  let fake: FakeCommentsBridge
  const closeWindow = vi.fn()
  const onSettled = vi.fn()
  beforeEach(() => {
    fake = installCommentsBridge()
    vi.clearAllMocks()
  })
  afterEach(() => {
    resetCommentPendingWrites()
    fake.uninstall()
  })

  function mount(request: CommentWindowRequest | null) {
    return renderHook(
      ({ current }) => useCommentSettleNotices({ panelId: PANEL, request: current, closeWindow, onSettled }),
      { initialProps: { current: request } }
    )
  }

  /** Sends `save` and has main answer "still saving". */
  function sendPending(save: CommentSaveRequest, draftKey?: string): void {
    trackCommentWrite(save, { file: 'child.html', ...(draftKey === undefined ? {} : { draftKey }) }).answered(PENDING)
  }

  it('a landed comment closes the window that sent it', () => {
    const request = newRequest()
    mount(request)
    sendPending(ADD, draftKeyOf(request))
    act(() => fake.emitSettled({ panelId: PANEL, op: 'add', draftToken: DRAFT_TOKEN, ok: true }))
    expect(closeWindow).toHaveBeenCalledTimes(1)
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('a landed write leaves another window open', () => {
    mount(threadsRequest({ threadKeys: ['t7'] }))
    sendPending(RESOLVE)
    act(() => fake.emitSettled({ panelId: PANEL, op: 'setStatus', threadKey: 't1', ok: true }))
    expect(closeWindow).not.toHaveBeenCalled()
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('a refusal closes nothing – the text waits in the drafts', () => {
    mount(newRequest())
    sendPending(ADD, draftKeyOf(newRequest()))
    act(() =>
      fake.emitSettled({ panelId: PANEL, op: 'add', draftToken: DRAFT_TOKEN, ok: false, code: ErrorCode.COMMENT_WRITE_FAILED })
    )
    expect(closeWindow).not.toHaveBeenCalled()
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('another panel\'s write is not this panel\'s news', () => {
    mount(null)
    sendPending({ ...ADD, panelId: 'preview-other' })
    act(() => fake.emitSettled({ panelId: 'preview-other', op: 'add', draftToken: DRAFT_TOKEN, ok: true }))
    expect(onSettled).not.toHaveBeenCalled()
  })
})
