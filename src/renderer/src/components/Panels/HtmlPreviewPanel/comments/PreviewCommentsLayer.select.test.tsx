// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's Select menu (#509 plan S8c, D17, D25, D33, M33, QG-4a F9):
 * comment items, a separator, then the `html-preview` prompts, with the one
 * builder's order and icons (#530); the menu's close still runs `onMenuClose`
 * once (D7), and a prompt's end hands focus back to the page. Add comment that
 * cannot be saved is greyed out with no reason line (owner, 2026-12-14). The
 * basic menu outside Select mode is pinned in `PreviewCommentsLayer.copy.test.tsx`.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  send: vi.fn(async (_request: unknown) => true),
  /** The dialog's send (#530 slice 6): a refusal stays in the dialog. */
  sendFromDialog: vi.fn(async (_request: unknown) => ({ outcome: 'sent', answer: null as { error: string } | null })),
  showPrompt: vi.fn(async (_config: unknown): Promise<string | null> => null),
  showConfirm: vi.fn(async (_config: unknown) => true),
  /** `false`: the layer renders with no dialog provider (`useOptionalDialog()` is `null`). */
  dialog: { provided: true }
}))
vi.mock('../../../../services/prompts/guardedPromptSend', () => ({ sendTextPrompt: mocks.send, sendTextPromptFromDialog: mocks.sendFromDialog }))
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
    onMenuClose: vi.fn(),
    onAddComment: vi.fn(),
    onCloseWindow: vi.fn(),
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

  it('is exactly Add comment, a separator, then Explain, Ask, Change, Prompt – no Copy, no "…" (#530)', () => {
    setup()
    expect(menuShape()).toEqual(['Add comment', '---', 'Explain', 'Ask', 'Change', 'Prompt'])
    expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeNull()
    expect(screen.getByTestId(`${TEST_IDS.COMMENT_MENU_PROMPT}-html-preview-explain`)).toBeInTheDocument()
  })

  it('draws the shared icons (#530 A1)', () => {
    setup({ menu: menuDraft({ promptFacts: FACTS, openThreadKeys: ['t1'] }) })
    const icons = screen.getAllByRole('menuitem').map(item => item.querySelector('svg')?.getAttribute('class') ?? '')
    const expected = ['message-square-text', 'message-square-plus', 'lightbulb', 'message-circle-question-mark', 'pencil', 'square-terminal']
    expected.forEach((name, at) => expect(icons[at]).toContain(`lucide-${name}`))
  })

  it('with no prompt wiring, the menu is the comment items only', () => {
    setup({ onPromptSent: undefined })
    expect(menuShape()).toEqual(['Add comment'])
  })

  it.each([
    ['a script-made element that is not in the file (main minted no draft)', { menu: menuDraft({ promptFacts: FACTS, draftToken: undefined, draftKey: undefined, target: undefined }) }],
    ['a part of the page that takes no comment', { menu: menuDraft({ promptFacts: FACTS, draftToken: undefined, draftKey: undefined, reason: 'frontmatter' as const }) }],
    ['comments unavailable for the page', { unavailable: 'too-large' as const }]
  ])('greys out Add comment on %s, with no reason line, and keeps the prompts (owner, 2026-12-14)', async (_case, patch) => {
    const { props } = setup(patch)
    expect(menuShape()).toEqual(['Add comment', '---', 'Explain', 'Ask', 'Change', 'Prompt'])
    const add = screen.getByTestId(TEST_IDS.COMMENT_MENU_ADD)
    expect(add).toHaveAttribute('aria-disabled', 'true')
    expect(add).not.toHaveAttribute('aria-describedby')
    expect(screen.queryByTestId(TEST_IDS.COMMENT_MENU_REASON)).toBeNull()
    await userEvent.click(add)
    expect(props.onAddComment).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: 'Explain' })).not.toHaveAttribute('aria-disabled')
  })

  it('with a selection, the one comment item is Add comment, on the selected words (T14)', async () => {
    const words = { text: 'We ship the beta', start: 0, end: 16, cut: false }
    const menu = menuDraft({ promptFacts: FACTS, selection: true, words })
    const { props } = setup({ menu })
    expect(menuShape()).toEqual(['Add comment', '---', 'Explain', 'Ask', 'Change', 'Prompt'])
    await userEvent.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(props.onAddComment).toHaveBeenCalledExactlyOnceWith(menu, 'words')
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
  })

  it('Explain sends filePath, domPath and the excerpt at once through the guarded send; onMenuClose runs once, chosen; focus returns to the page', async () => {
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      promptId: 'html-preview-explain',
      variables: expect.objectContaining({ filePath: '/project/index.html', domPath: FACTS.domPath, outerHtmlExcerpt: FACTS.outerHtml })
    }))
    // No "Send anyway?" question is passed any more: main's guard alone decides (#530 N2)
    expect(mocks.send.mock.calls[0][0]).not.toHaveProperty('confirm')
    expect(mocks.showPrompt).not.toHaveBeenCalled()
    expect(props.onMenuClose).toHaveBeenCalledTimes(1)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
    // The send's announcement goes to the tab's polite region.
    const request = mocks.send.mock.calls[0][0] as { announce: (text: string) => void }
    request.announce('Sent Explain to zsh')
    expect(props.onPromptSent).toHaveBeenCalledWith('Sent Explain to zsh')
  })

  it('Ask → Cancel sends nothing, the dialog label opens and closes, and focus returns to the page', async () => {
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ask' }))
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
    expect(mocks.showPrompt).toHaveBeenCalledTimes(1)
    expect(mocks.send).not.toHaveBeenCalled()
    expect(props.onPromptDialog).toHaveBeenNthCalledWith(1, true)
    expect(props.onPromptDialog).toHaveBeenNthCalledWith(2, false)
    expect(props.onMenuClose).toHaveBeenCalledTimes(1)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
  })

  it('Change with an instruction: the dialog sends it as userInput itself (#530 slice 6)', async () => {
    mocks.showPrompt.mockImplementationOnce(async config => {
      const answer = await (config as { send: (value: string) => Promise<unknown> }).send('Make it red')
      return answer === null ? 'Make it red' : null
    })
    const { props } = setup()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Change' }))
    await waitFor(() => expect(mocks.sendFromDialog).toHaveBeenCalledTimes(1))
    expect(mocks.sendFromDialog).toHaveBeenCalledWith(
      expect.objectContaining({ promptId: 'html-preview-change', variables: expect.objectContaining({ userInput: 'Make it red', domPath: FACTS.domPath }) })
    )
    expect(mocks.send).not.toHaveBeenCalled()
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
  })

  it('a pick the page could not describe keeps the prompts, disabled, each with its reason', () => {
    setup({ menu: menuDraft() })
    for (const name of ['Explain', 'Ask', 'Change', 'Prompt']) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toHaveAttribute('aria-disabled', 'true')
      expect(item).toHaveAccessibleDescription("Erfana can't describe this element to an agent.")
    }
  })

  it('M33 a click on commented words puts Open thread first; it opens the threads, chosen', async () => {
    const menu = menuDraft({ promptFacts: FACTS, openThreadKeys: ['t1'] })
    const { props } = setup({ menu })
    expect(menuShape()).toEqual(['Open thread', 'Add comment', '---', 'Explain', 'Ask', 'Change', 'Prompt'])
    await userEvent.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD))
    expect(props.onOpenThreads).toHaveBeenCalledWith(menu)
    expect(props.onMenuClose).toHaveBeenCalledWith(true)
  })

  it('without a dialog provider, Explain still sends and asks nothing; the prompts that need input are disabled', async () => {
    mocks.dialog.provided = false
    const { props } = setup()
    for (const name of ['Ask', 'Change', 'Prompt']) expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    expect(mocks.showConfirm).not.toHaveBeenCalled()
    await waitFor(() => expect(props.onReturnToPage).toHaveBeenCalledTimes(1))
  })

  it('M33 outside Select mode no Open thread is offered', () => {
    setup({ mode: false, menu: menuDraft({ openThreadKeys: ['t1'] }) })
    expect(screen.queryByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD)).toBeNull()
  })
})
