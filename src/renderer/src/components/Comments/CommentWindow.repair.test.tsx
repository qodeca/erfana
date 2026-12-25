// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One comment that turns damaged, or is repaired, while its window is open
 * (comments-v2 OD-05, C-14.5; spec 024 state table S-07, W-03, W-04). Main
 * names a readable comment by a thread key and a damaged one by a block key;
 * the window follows the comment from one to the other, and says "removed"
 * only for a comment that is really gone. In both previews.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../../shared/errors'
import type { CommentFileView, CommentSaveResult } from '../../../../shared/ipc/preview-comment-schema'
import { commentDrafts, type CommentListState } from '../../stores/usePreviewCommentStore'
import {
  damaged,
  fileView,
  installCommentsBridge,
  message,
  thread,
  threadsRequest
} from '../Panels/HtmlPreviewPanel/comments/__test-helpers__/commentTestKit'
import { MARKDOWN_WORDS } from './commentCopyWords'
import { CommentWindow, type CommentWindowProps } from './CommentWindow'
import { resetCommentPendingWrites } from './commentPendingWrites'
import { CommentWordsContext } from './commentWords'

type Damaged = CommentFileView['damaged'][number]

const ready = (generation: number, patch: Partial<CommentFileView>): CommentListState => ({
  status: 'ready',
  generation,
  files: [fileView(patch)]
})

/** The block `b{seed}` that thread `t{of}` is while it is damaged. */
const damagedOf = (seed: number, of = 1, patch: Partial<Damaged> = {}): Damaged =>
  damaged(seed, {
    reason: 'readable-mismatch',
    threadKey: `t${of}`,
    rebuild: { lines: [{ file: 'Mesage 1', data: 'Message 1' }] },
    ...patch
  })

const onBlock = threadsRequest({ threadKeys: [], blockKeys: ['b1'] })
const onThread = threadsRequest()

function setup(patch: Partial<CommentWindowProps>, markdown = false) {
  const props: CommentWindowProps = {
    request: onBlock,
    list: ready(1, { damaged: [damagedOf(1)] }),
    identity: { authorName: 'Ada', identityNoticeSeen: true },
    notVisible: [],
    now: () => new Date(2026, 9, 26, 12, 0),
    locale: 'en-GB',
    onClose: vi.fn(),
    onSaveIdentity: vi.fn(async () => true),
    onSave: vi.fn(async (): Promise<CommentSaveResult> => ({ ok: true, threadKey: null })),
    onWritten: vi.fn(),
    onRefresh: vi.fn(),
    onPickAgain: vi.fn(),
    onOpenInSource: vi.fn(),
    onCopyRaw: vi.fn(),
    ...patch
  }
  const wrap = (p: CommentWindowProps) =>
    markdown ? (
      <CommentWordsContext.Provider value={MARKDOWN_WORDS}>
        <CommentWindow {...p} />
      </CommentWordsContext.Provider>
    ) : (
      <CommentWindow {...p} />
    )
  const view = render(wrap(props))
  return { props, show: (list: CommentListState) => view.rerender(wrap({ ...props, list })) }
}

async function repair(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByTestId('comment-rebuild'))
  await user.click(screen.getByTestId('comment-rebuild-run'))
}

const expectHealthy = (props: CommentWindowProps): void => {
  expect(screen.queryByTestId('comment-removed')).toBeNull()
  expect(screen.queryByTestId('comment-damaged')).toBeNull()
  expect(screen.getByTestId('comment-reply-field')).toBeInTheDocument()
  expect(props.onClose).not.toHaveBeenCalled()
}

let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})
afterEach(() => {
  portalRoot.remove()
  commentDrafts.reset()
  resetCommentPendingWrites()
})

describe.each([
  ['HTML', false],
  ['Markdown', true]
])('CommentWindow – a repaired comment (%s)', (_name, markdown) => {
  it('OD-05 after a repair the window shows the healthy thread: not "damaged", not "removed", not "updated"', async () => {
    const user = userEvent.setup()
    const { props, show } = setup({}, markdown)
    await repair(user)
    show(ready(2, { threads: [thread(1)] }))
    expectHealthy(props)
    expect(screen.queryByTestId('comment-updated')).toBeNull()
    expect(screen.getByTestId('comment-window')).toHaveTextContent('Message 1')
    // The button that was pressed is gone: focus stays in the dialog.
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true))
    // Later lists keep showing it.
    show(ready(3, { threads: [thread(1), thread(2)] }))
    expectHealthy(props)
  })

  it('S-07 a comment that turns damaged while its window is open shows as damaged, not removed, and keeps the typed reply', async () => {
    const user = userEvent.setup()
    const { props, show } = setup({ request: onThread, list: ready(1, { threads: [thread(1)] }) }, markdown)
    await user.type(screen.getByTestId('comment-reply-field'), 'Half a reply')
    show(ready(2, { damaged: [damagedOf(1)] }))
    expect(screen.queryByTestId('comment-removed')).toBeNull()
    expect(screen.getByTestId('comment-damaged')).toBeInTheDocument()
    // Repaired – by this window, with the status it claimed: its own write is not "updated from the file".
    await repair(user)
    show(ready(3, { threads: [thread(1, { rawHash: 'f'.repeat(64) })] }))
    expectHealthy(props)
    expect(screen.queryByTestId('comment-updated')).toBeNull()
    expect(screen.getByTestId('comment-reply-field')).toHaveValue('Half a reply')
  })
})

describe('CommentWindow – a comment followed between its thread and its damaged block', () => {
  it('OD-05 Mark resolved shows the resolved thread', async () => {
    const user = userEvent.setup()
    const claims = { lines: [{ file: 'status: resolved', data: 'status: open' }], claims: 'resolved' as const }
    const { props, show } = setup({ list: ready(1, { damaged: [damagedOf(1, 1, { rebuild: claims })] }) })
    await user.click(screen.getByTestId('comment-rebuild'))
    await user.click(screen.getByTestId('comment-rebuild-mark-resolved'))
    show(ready(2, { threads: [thread(1, { status: 'resolved' })] }))
    expect(screen.queryByTestId('comment-removed')).toBeNull()
    expect(screen.queryByTestId('comment-damaged')).toBeNull()
    expect(screen.getByTestId('comment-window')).toHaveTextContent(/resolved/i)
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('OD-05 a repair made outside Erfana is followed too', () => {
    const { props, show } = setup({})
    show(ready(2, { threads: [thread(1)] }))
    expectHealthy(props)
  })

  it('S-07 a damaged block edited or moved again has a new block key: the window shows it as it is now', () => {
    const { show } = setup({})
    show(ready(2, { damaged: [damagedOf(5, 1, { raw: '<!-- edited again -->' })] }))
    expect(screen.queryByTestId('comment-removed')).toBeNull()
    expect(screen.getByTestId('comment-damaged-raw')).toHaveTextContent('<!-- edited again -->')
  })

  it('S-07 while the block it opened on is listed, the window shows only that one of several with the same id', () => {
    const { show } = setup({ list: ready(1, { damaged: [damagedOf(1), damagedOf(2)] }) })
    expect(screen.getAllByTestId('comment-damaged')).toHaveLength(1)
    show(ready(2, { damaged: [damagedOf(1), damagedOf(2)] }))
    expect(screen.getAllByTestId('comment-damaged')).toHaveLength(1)
  })

  it('S-07 a new reply after an outside repair still says Updated (W-03)', () => {
    const { show } = setup({ request: onThread, list: ready(1, { threads: [thread(1)] }) })
    show(ready(2, { damaged: [damagedOf(1)] }))
    show(ready(3, { threads: [thread(1, { rawHash: 'f'.repeat(64), messages: [message(1), message(5)] })] }))
    expect(screen.getByTestId('comment-updated')).toBeInTheDocument()
  })

  it('W-03 an outside change right after this window repaired its own block still says Updated', async () => {
    const user = userEvent.setup()
    const { show } = setup({})
    await repair(user)
    show(ready(2, { threads: [thread(1)] }))
    show(ready(3, { threads: [thread(1, { rawHash: 'f'.repeat(64), messages: [message(1), message(5)] })] }))
    expect(screen.getByTestId('comment-updated')).toBeInTheDocument()
  })

  it('W-03 a refused repair is not this window\'s write: the next outside change says Updated', async () => {
    const user = userEvent.setup()
    const { show } = setup({
      request: onThread,
      list: ready(1, { threads: [thread(1)] }),
      onSave: vi.fn(async (): Promise<CommentSaveResult> => ({ ok: false, code: ErrorCode.COMMENT_BLOCK_CHANGED }))
    })
    show(ready(2, { damaged: [damagedOf(1)] }))
    await repair(user)
    expect(await screen.findByTestId('comment-save-error')).toBeInTheDocument()
    expect(screen.getByTestId('comment-damaged')).toBeInTheDocument()
    show(ready(3, { threads: [thread(1, { rawHash: 'f'.repeat(64) })] }))
    expect(screen.getByTestId('comment-updated')).toBeInTheDocument()
  })

  it('W-04 a comment damaged and then really removed outside Erfana still says removed', () => {
    const { show } = setup({ request: onThread, list: ready(1, { threads: [thread(1)] }) })
    show(ready(2, { damaged: [damagedOf(1)] }))
    show(ready(3, {}))
    expect(screen.getByTestId('comment-removed')).toBeInTheDocument()
  })

  it('W-04 a damaged block with no readable id cannot be followed: gone means removed', () => {
    const { show } = setup({ list: ready(1, { damaged: [damaged(1)] }) })
    show(ready(2, { threads: [thread(1)] }))
    expect(screen.getByTestId('comment-removed')).toBeInTheDocument()
  })

  it('W-04 deleting the damaged block of a thread the window opened on closes it, never "removed"', async () => {
    const user = userEvent.setup()
    const { props, show } = setup({ request: onThread, list: ready(1, { threads: [thread(1)] }) })
    show(ready(2, { damaged: [damagedOf(1)] }))
    await user.click(screen.getByTestId('comment-delete-block'))
    await user.click(screen.getByTestId('comment-delete-block-confirm'))
    show(ready(3, {}))
    expect(screen.queryByTestId('comment-removed')).toBeNull()
    await waitFor(() => expect(props.onClose).toHaveBeenCalled())
  })

  it('W-04 deleting one of two blocks with the same id closes the window: it does not jump to the other one', async () => {
    const user = userEvent.setup()
    const { props, show } = setup({ list: ready(1, { damaged: [damagedOf(1), damagedOf(2)] }) })
    await user.click(screen.getByTestId('comment-delete-block'))
    await user.click(screen.getByTestId('comment-delete-block-confirm'))
    show(ready(2, { threads: [thread(1)] }))
    await waitFor(() => expect(props.onClose).toHaveBeenCalled())
  })

  it('W-10 a repair answered "still saving" clears its banner when it lands', async () => {
    const fake = installCommentsBridge()
    try {
      const user = userEvent.setup()
      const { props, show } = setup({
        onSave: vi.fn(async (): Promise<CommentSaveResult> => ({ ok: false, code: ErrorCode.COMMENT_SAVE_PENDING }))
      })
      await repair(user)
      expect(await screen.findByTestId('comment-save-error')).toBeInTheDocument()
      act(() => fake.emitSettled({ panelId: 'preview-index', op: 'rebuildBlock', blockKey: 'b1', ok: true }))
      show(ready(2, { threads: [thread(1)] }))
      expect(screen.queryByTestId('comment-save-error')).toBeNull()
      expectHealthy(props)
    } finally {
      fake.uninstall()
    }
  })
})
