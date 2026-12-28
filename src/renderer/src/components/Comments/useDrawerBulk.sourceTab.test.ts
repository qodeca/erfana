// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link useDrawerBulk} and the source code tabs of the files it writes: they
 * look at the disk after a run, and again when a slow file ends.
 */
import { act, renderHook } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../../shared/errors'
import type { CommentBulkResult, CommentBulkSettled } from '../../../../shared/ipc/comment-common-schema'
import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import type { CommentListState } from '../../stores/usePreviewCommentStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { fileView, thread } from '../Panels/HtmlPreviewPanel/comments/__test-helpers__/commentTestKit'
import { useDrawerBulk, type DrawerBulkHost } from './useDrawerBulk'

const FILE = fileView({ threads: [thread(1, { change: { state: 'changed', was: 'Buy now', now: 'Buy today' } })] })
const OTHER = fileView({ fileKey: 'other', filePath: '/project/other.html', displayPath: 'other.html', threads: [] })
const LIST: CommentListState = { status: 'ready', files: [FILE], generation: 1 }

describe('useDrawerBulk – the source code tab of a written file', () => {
  const checkDisk = vi.fn()
  /** The tab of a file that no run wrote. */
  const checkOther = vi.fn()
  let settle: (event: CommentBulkSettled) => void

  beforeEach(() => {
    settle = () => {}
    checkOther.mockClear()
    editorSaveRegistry.register('editor-other', { save: vi.fn(), hasConflict: () => false, holdAutosave: () => () => {}, checkDisk: checkOther })
    editorSaveRegistry.register('editor-index', { save: vi.fn(), hasConflict: () => false, holdAutosave: () => () => {}, checkDisk })
    const panel = { id: 'editor-index', params: { filePath: FILE.filePath }, view: { contentComponent: 'editor' } }
    const other = { id: 'editor-other', params: { filePath: OTHER.filePath }, view: { contentComponent: 'editor' } }
    useProjectStore.setState({ dockviewApi: { panels: [panel, other] } as unknown as DockviewApi })
  })
  afterEach(() => {
    editorSaveRegistry.reset()
    useProjectStore.setState({ dockviewApi: null })
    checkDisk.mockClear()
  })

  /** Confirms the review; main has not answered yet. */
  function startResolve(answer: DrawerBulkHost['run']) {
    const host: DrawerBulkHost = {
      run: answer,
      onSettled: (listener) => {
        settle = listener
        return () => {}
      },
      identity: { authorName: 'Ada', identityNoticeSeen: true },
      onSaveIdentity: async () => true
    }
    const relist = vi.fn()
    const { result, rerender } = renderHook(({ list }) => useDrawerBulk(list, 'open', host, relist, vi.fn()), { initialProps: { list: LIST } })
    const showList = (list: CommentListState): void => rerender({ list })
    act(() => result.current.open('resolve'))
    expect(checkDisk).not.toHaveBeenCalled()
    act(() => result.current.confirm())
    return { relist, showList, reopen: () => act(() => result.current.open('resolve')) }
  }

  async function resolveAll(answer: DrawerBulkHost['run']) {
    const drawer = startResolve(answer)
    await act(async () => {})
    expect(drawer.relist).toHaveBeenCalledTimes(1)
    return drawer
  }

  it('looks at the disk after the run', async () => {
    await resolveAll(async () => ({ ok: true, files: [{ fileKey: FILE.fileKey, ok: true, done: 1 }] }))
    expect(checkDisk).toHaveBeenCalledTimes(1)
  })

  it('looks at the disk again when a file answered "still saving" lands', async () => {
    await resolveAll(async () => ({ ok: true, files: [{ fileKey: FILE.fileKey, ok: false, code: ErrorCode.COMMENT_SAVE_PENDING }] }))
    checkDisk.mockClear()
    act(() => settle({ panelId: 'preview-index', fileKey: FILE.fileKey, ok: true }))
    expect(checkDisk).toHaveBeenCalledTimes(1)
  })

  describe('the list changes, for the page moved to another file', () => {
    const OTHER_LIST: CommentListState = { status: 'ready', files: [OTHER], generation: 2 }
    const PENDING: DrawerBulkHost['run'] = async () => ({ ok: true, files: [{ fileKey: FILE.fileKey, ok: false, code: ErrorCode.COMMENT_SAVE_PENDING }] })

    it('during the run: the written file is looked at, not the listed one', async () => {
      let answer = (_result: CommentBulkResult): void => {}
      const { showList } = startResolve(() => new Promise((resolve) => (answer = resolve)))
      showList(OTHER_LIST)
      await act(async () => answer({ ok: true, files: [{ fileKey: FILE.fileKey, ok: true, done: 1 }] }))
      expect(checkDisk).toHaveBeenCalledTimes(1)
      expect(checkOther).not.toHaveBeenCalled()
    })

    it('before a slow file ends: the same, also when the review was opened again since', async () => {
      const { showList, reopen } = await resolveAll(PENDING)
      reopen()
      showList(OTHER_LIST)
      checkDisk.mockClear()
      act(() => settle({ panelId: 'preview-index', fileKey: FILE.fileKey, ok: true }))
      expect(checkDisk).toHaveBeenCalledTimes(1)
      expect(checkOther).not.toHaveBeenCalled()
    })
  })
})
