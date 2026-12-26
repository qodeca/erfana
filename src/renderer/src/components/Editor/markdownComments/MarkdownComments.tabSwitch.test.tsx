// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A half-written comment outlives a visit to another tab: the reader goes to
 * the source code tab and back, and the drawer and the words are still there.
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../../constants/testids'
import { Harness, addCommentOn, fileView, installApi, resetStores, setSettings } from './__test-utils__/harness'

const DOC = ['# Plan', '', 'First paragraph.', ''].join('\n')

let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
  Element.prototype.scrollIntoView ??= vi.fn()
  resetStores()
  installApi(fileView())
  setSettings()
})
afterEach(() => {
  portalRoot.remove()
  resetStores()
  vi.restoreAllMocks()
})

it('024-AC-006: the drawer and the half-written comment are there again after a visit to the source code tab', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<Harness content={DOC} />)
  await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
  expect(await screen.findByTestId(TEST_IDS.COMMENT_DRAWER)).toBeVisible()
  await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE))
  await addCommentOn(user, screen.getByText('First paragraph.'))
  await user.type(await screen.findByTestId('comment-new-field'), 'half a thought')

  rerender(<Harness content={DOC} isVisible={false} isActivePanel={false} />)
  await act(async () => {})
  expect(screen.queryByTestId('comment-window')).toBeNull()
  expect(screen.queryByTestId(TEST_IDS.COMMENT_DRAWER)).toBeNull()

  rerender(<Harness content={DOC} />)
  await act(async () => {})
  expect(screen.getByTestId(TEST_IDS.COMMENT_DRAWER)).toBeVisible()
  expect(await screen.findByTestId('comment-new-field')).toHaveValue('half a thought')
})
