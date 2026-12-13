// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's Select menu (#509 plan S8c, D17, D25, D33, M33, QG-4a F9):
 * comment items, a separator, then the `html-preview` prompts; the menu's
 * close still runs `onMenuClose` once (D7), and a prompt's end hands focus
 * back to the page. The menu outside Select mode is pinned in
 * `PreviewCommentsLayer.test.tsx`.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  send: vi.fn(async (_request: unknown) => true),
  showPrompt: vi.fn(async (_config: unknown): Promise<string | null> => null),
  showConfirm: vi.fn(async (_config: unknown) => true),
  /** `false`: the layer renders with no dialog provider (`useOptionalDialog()` is `null`). */
  dialog: { provided: true }
}))
vi.mock('../../../ContextMenu/previewPromptSend', () => ({ sendPreviewPrompt: mocks.send }))
vi.mock('../../../Dialog/DialogContext', () => ({
  useOptionalDialog: () => (mocks.dialog.provided ? { showPrompt: mocks.showPrompt, showConfirm: mocks.showConfirm } : null)
}))

import { INITIAL_PANEL_COMMENT_STATE } from '../../../../stores/usePreviewCommentStore'
import { useOverlayOccluderStore } from '../../../../stores/useOverlayOccluderStore'
import { menuDraft } from './__test-helpers__/commentTestKit'
import { TEST_IDS } from '../../../../constants/testids'
import { PreviewCommentsLayer, type PreviewCommentsLayerProps } from './PreviewCommentsLayer'

const FACTS = { domPath: 'html:nth-of-type(1) > body:nth-of-type(1) > button#buy:nth-of-type(1)', outerHtml: '<button id="buy">Buy</button>', cut: true as const }

function setup(patch: Partial<PreviewCommentsLayerProps> = {}) {
  const props: PreviewCommentsLayerProps = {
    menu: menuDraft({ promptFacts: FACTS }),
    mode: true,
    request: null,
    list: INITIAL_PANEL_COMMENT_STATE.list,
    identity: { authorName: 'Ada', identityNoticeSeen: true },
    notVisible: [],
    polite: '',
    assertive: '',
    getArea: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    onMenuClose: vi.fn(),
    onAddComment: vi.fn(),
    onCloseWindow: vi.fn(),
    onNewComment: vi.fn(),
    onSaveIdentity: vi.fn(async () => true),
    onSave: vi.fn(async () => ({ ok: true as const, threadKey: 't1' })),
    onWritten: vi.fn(),
    onRefresh: vi.fn(),
    onPickAgain: vi.fn(),
    onOpenInSource: vi.fn(),
    onCopyRaw: vi.fn(),
    onPromptSent: vi.fn(),
    onPromptDialog: vi.fn(),
    onReturnToPage: vi.fn(),
    onOpenThreads: vi.fn(),
    ...patch
  }
  return { props, ...render(<PreviewCommentsLayer {...props} />) }
}

/** The menu's children, items and separators, as their names. */
const menuShape = (): string[] =>
  [...screen.getByTestId('comment-context-menu').querySelectorAll('[role="menuitem"], [role="separator"]')].map(node =>
    node.getAttribute('role') === 'separator' ? '---' : (node.textContent ?? '').trim()
  )

describe('PreviewCommentsLayer – the Select menu', () => {
  let portalRoot: HTMLDivElement
  beforeEach(() => {
    useOverlayOccluderStore.getState().reset()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })
  afterEach(() => {
    portalRoot.remove()
    mocks.dialog.provided = true
    vi.clearAllMocks()
  })

  it('is exactly the comment items, a separator, then Explain, Ask…, Change…, Prompt… – no Copy selection', () => {
    setup()
    expect(menuShape()).toEqual(['Add comment', '---', 'Explain', 'Ask…', 'Change…', 'Prompt…'])
    expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeNull()
    expect(screen.getByTestId(`${TEST_IDS.COMMENT_MENU_PROMPT}-html-preview-explain`)).toBeInTheDocument()
  })

  it('outside Select mode, or with no prompt wiring, the menu is unchanged: comment items, a separator, Copy selection', () => {
    const { unmount } = setup({ mode: false })
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeInTheDocument()
    expect(screen.queryByText('Explain')).toBeNull()
    unmount()
    setup({ onPromptSent: undefined })
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeInTheDocument()
  })

  it('Explain sends filePath, domPath and the excerpt at once through the guarded send; onMenuClose runs once, chosen; focus returns to the page', async () => {
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      promptId: 'html-preview-explain',
      variables: expect.objectContaining({ filePath: '/project/index.html', domPath: FACTS.domPath, outerHtmlExcerpt: FACTS.outerHtml }),
      confirm: mocks.showConfirm
    }))
    expect(mocks.showPrompt).not.toHaveBeenCalled()
    expect(props.onMenuClose).toHaveBeenCalledTimes(1)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
    // The send's announcement goes to the tab's polite region.
    const request = mocks.send.mock.calls[0][0] as { announce: (text: string) => void }
    request.announce('Sent Explain to zsh')
    expect(props.onPromptSent).toHaveBeenCalledWith('Sent Explain to zsh')
  })

  it('Ask… → Cancel sends nothing, the dialog label opens and closes, and focus returns to the page', async () => {
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ask…' }))
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
    expect(mocks.showPrompt).toHaveBeenCalledTimes(1)
    expect(mocks.send).not.toHaveBeenCalled()
    expect(props.onPromptDialog).toHaveBeenNthCalledWith(1, true)
    expect(props.onPromptDialog).toHaveBeenNthCalledWith(2, false)
    expect(props.onMenuClose).toHaveBeenCalledTimes(1)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
  })

  it('Change… with an instruction sends it as userInput', async () => {
    mocks.showPrompt.mockResolvedValueOnce('Make it red')
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Change…' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ promptId: 'html-preview-change', variables: expect.objectContaining({ userInput: 'Make it red', domPath: FACTS.domPath }) }))
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
  })

  it('a pick the page could not describe keeps the prompts, disabled, each with its reason', () => {
    setup({ menu: menuDraft() })
    for (const name of ['Explain', 'Ask…', 'Change…', 'Prompt…']) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toHaveAttribute('aria-disabled', 'true')
      expect(item).toHaveAccessibleDescription("Erfana can't describe this element to an agent.")
    }
  })

  it('M33 a click on commented words puts Open thread first; it opens the threads, chosen', async () => {
    const menu = menuDraft({ promptFacts: FACTS, openThreadKeys: ['t1'] })
    const { props } = setup({ menu })
    expect(menuShape()).toEqual(['Open thread', 'Add comment', '---', 'Explain', 'Ask…', 'Change…', 'Prompt…'])
    await userEvent.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD))
    expect(props.onOpenThreads).toHaveBeenCalledWith(menu)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
  })

  it('without a dialog provider, Explain still sends but the shell guard answers "Send anyway?" with no; the prompts that need input are disabled', async () => {
    mocks.dialog.provided = false
    const { props } = setup()
    for (const name of ['Ask…', 'Change…', 'Prompt…']) expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    const request = mocks.send.mock.calls[0][0] as { confirm: (config: unknown) => Promise<boolean> }
    expect(request.confirm).not.toBe(mocks.showConfirm)
    await expect(request.confirm({ title: 'Send anyway?' })).resolves.toBe(false)
    expect(mocks.showConfirm).not.toHaveBeenCalled()
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
  })

  it('M33 outside Select mode no Open thread is offered', () => {
    setup({ mode: false, menu: menuDraft({ openThreadKeys: ['t1'] }) })
    expect(screen.queryByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD)).toBeNull()
  })
})
