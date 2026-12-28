// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode and the comment list in a narrow preview: the list takes the whole width, so only one of the two can
 * be on. Driven through the test-only `.txt` preview, the smallest real user of the shared overlay host.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommentFileView } from '../../../../../shared/ipc/comment-common-schema'
import { TEST_IDS } from '../../../constants/testids'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { usePreviewCommentStore } from '../../../stores/usePreviewCommentStore'
import { globalSettings } from '../../../test-utils/globalSettings'
import { DialogProvider } from '../../Dialog'
import { ToastProvider } from '../../Toast/ToastContext'
import { TXT_FILE_PATH, TXT_PANEL_ID, TxtCommentsPreview } from '../__conformance__/txt/TxtCommentsPreview'
import { DRAWER_FULL_BELOW_PX } from '../useNarrowPanel'
import type { RendererCommentSource } from './useCommentOverlayHost'

const FILE: CommentFileView = { fileKey: 'file-key', displayPath: 'notes.txt', filePath: TXT_FILE_PATH, frame: false, writable: true, threads: [], damaged: [], newer: [] }

async function renderAt(width: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 600))
  const source = {
    list: vi.fn(async () => ({ ok: true as const, file: FILE, placements: [] })),
    openDraft: vi.fn(async () => ({ ok: true as const, draftToken: 'a'.repeat(32) })),
    save: vi.fn(async () => ({ ok: true as const, threadKey: 'new-thread' })),
    onChanged: vi.fn(() => () => {})
  } satisfies RendererCommentSource
  render(
    <ToastProvider>
      <DialogProvider>
        <TxtCommentsPreview text={'Intro.\n\nLast.\n'} source={source} />
      </DialogProvider>
    </ToastProvider>
  )
  await waitFor(() => expect(usePreviewCommentStore.getState().panels.get(TXT_PANEL_ID)?.list.status).toBe('ready'))
  return userEvent.setup()
}

const modeTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
const listTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)
const scroller = (): HTMLElement => document.querySelector<HTMLElement>('.txt-preview')!

beforeEach(() => {
  usePreviewCommentStore.getState().reset()
  useGlobalSettingsStore.setState({ settings: globalSettings({ comments: { authorName: 'Test Reviewer', identityNoticeSeen: true } }) })
})
afterEach(() => vi.restoreAllMocks())

describe('useCommentOverlayHost – a narrow panel', () => {
  it('turning Select mode on closes the list and moves focus to the preview', async () => {
    const user = await renderAt(DRAWER_FULL_BELOW_PX - 1)
    await user.click(listTool())
    expect(listTool()).toHaveAttribute('aria-expanded', 'true')
    await user.click(modeTool())
    expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    expect(listTool()).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(scroller()).toHaveFocus())
  })

  it('opening the list ends Select mode', async () => {
    const user = await renderAt(DRAWER_FULL_BELOW_PX - 1)
    await user.click(modeTool())
    expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    await user.click(listTool())
    expect(listTool()).toHaveAttribute('aria-expanded', 'true')
    expect(modeTool()).toHaveAttribute('aria-pressed', 'false')
  })

  it('at the full-width limit the list is a side panel: both stay on, whichever comes first', async () => {
    const user = await renderAt(DRAWER_FULL_BELOW_PX)
    await user.click(listTool())
    await user.click(modeTool())
    expect(listTool()).toHaveAttribute('aria-expanded', 'true')
    expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    await user.click(listTool())
    await user.click(listTool())
    expect(listTool()).toHaveAttribute('aria-expanded', 'true')
    expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
  })
})
