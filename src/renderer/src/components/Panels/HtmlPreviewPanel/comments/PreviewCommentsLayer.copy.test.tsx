// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The HTML preview's menu outside Select mode is the basic menu (#530 A6): Copy
 * with the Markdown Preview's label, icon and hint – no comment and no prompt
 * items; disabled (never hidden) without a selection, and focus back to the
 * page after it ran (#463). In Select mode the menu has no Copy.
 *
 * Its own file because the platform mock hoists to module scope
 * (docs/windows/contributing.md § Test-file split policy).
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INITIAL_PANEL_COMMENT_STATE } from '../../../../stores/usePreviewCommentStore'
import { useOverlayOccluderStore } from '../../../../stores/useOverlayOccluderStore'
import { isMacOS } from '../../../../utils/platform'
import { TEST_IDS } from '../../../../constants/testids'
import { menuDraft } from './__test-helpers__/commentTestKit'
import { PreviewCommentsLayer, type PreviewCommentsLayerProps } from './PreviewCommentsLayer'

vi.mock('../../../../utils/platform', () => ({ isMacOS: vi.fn(), isWindows: vi.fn() }))

const WORDS = { text: 'We ship the beta to ten customers', start: 20, end: 33, cut: false }
/** A right-click on selected words a comment could go on. */
const ON_WORDS = { selection: true as const, copyable: true as const, words: WORDS }

function setup(patch: Partial<PreviewCommentsLayerProps> = {}) {
  const props: PreviewCommentsLayerProps = {
    menu: menuDraft(),
    request: null,
    list: INITIAL_PANEL_COMMENT_STATE.list,
    identity: { authorName: 'Ada', identityNoticeSeen: true },
    notVisible: [],
    onMenuClose: vi.fn(),
    onAddComment: vi.fn(),
    onCopySelection: vi.fn(),
    onSelectAll: vi.fn(),
    mode: false,
    onCloseWindow: vi.fn(),
    onSaveIdentity: vi.fn(async () => true),
    onSave: vi.fn(async () => ({ ok: true as const, threadKey: 't1' })),
    onWritten: vi.fn(),
    onRefresh: vi.fn(),
    onPickAgain: vi.fn(),
    onOpenInSource: vi.fn(),
    onCopyRaw: vi.fn(),
    ...patch
  }
  return { props, ...render(<PreviewCommentsLayer {...props} />) }
}

const copyItem = (): HTMLElement => screen.getByRole('menuitem', { name: 'Copy' })

describe('PreviewCommentsLayer – the basic menu outside Select mode (#463, #530 A6)', () => {
  let portalRoot: HTMLDivElement
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isMacOS).mockReturnValue(false)
    useOverlayOccluderStore.getState().reset()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })
  afterEach(() => portalRoot.remove())

  it('M-02 outside Select mode on a selection: Copy and Select all – no comment item, no prompt, no separator – with the Markdown Preview test id (#530 A6)', () => {
    setup({ menu: menuDraft(ON_WORDS) })
    const items = screen.getAllByRole('menuitem')
    expect(items.map(item => item.querySelector('.context-menu-label')?.textContent)).toEqual(['Copy', 'Select all'])
    expect(screen.getByRole('menu')).toHaveAccessibleName('Preview actions')
    expect(copyItem()).not.toHaveAttribute('aria-disabled')
    expect(copyItem()).toHaveAttribute('data-testid', TEST_IDS.CONTEXT_MENU_ITEM_COPY)
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })

  it('shows Ctrl+C on Windows and Linux', () => {
    setup({ menu: menuDraft(ON_WORDS) })
    expect(copyItem()).toHaveTextContent('CopyCtrl+C')
  })

  it('shows ⌘C on macOS', () => {
    vi.mocked(isMacOS).mockReturnValue(true)
    setup({ menu: menuDraft(ON_WORDS) })
    expect(copyItem()).toHaveTextContent('Copy⌘C')
  })

  it('without a selection: shown, disabled, and inert', async () => {
    const user = userEvent.setup()
    const { props } = setup({ menu: menuDraft() })
    expect(copyItem()).toHaveAttribute('aria-disabled', 'true')
    await user.click(copyItem())
    expect(props.onCopySelection).not.toHaveBeenCalled()
  })

  it('on a selection: a click copies once, and the menu closes with focus back to the page', async () => {
    const user = userEvent.setup()
    const { props } = setup({ menu: menuDraft(ON_WORDS) })
    await user.click(copyItem())
    expect(props.onCopySelection).toHaveBeenCalledTimes(1)
    expect(props.onAddComment).not.toHaveBeenCalled()
    // `false`: nothing opened in its place, so the page takes focus back.
    expect(props.onMenuClose).toHaveBeenCalledWith(false)
  })

  it('from the keyboard: Copy takes focus on open, and Enter copies', async () => {
    const user = userEvent.setup()
    const { props } = setup({ menu: menuDraft(ON_WORDS) })
    expect(copyItem()).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(props.onCopySelection).toHaveBeenCalledTimes(1)
    expect(props.onAddComment).not.toHaveBeenCalled()
  })

  it('stays enabled when comments are unavailable for the file: copying does not depend on them (M-10)', () => {
    const NO_DRAFT = { draftToken: undefined, draftKey: undefined, target: undefined }
    setup({ menu: menuDraft({ ...NO_DRAFT, copyable: true, reason: 'encoding' }), unavailable: 'too-large' })
    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
    expect(copyItem()).not.toHaveAttribute('aria-disabled')
    expect(copyItem()).not.toHaveAttribute('aria-describedby')
  })

  // The comment part of a pick says nothing for a whole element's text, or for text no comment can go on.
  it('is on for selected text that no comment can go on', async () => {
    const user = userEvent.setup()
    const { props } = setup({ menu: menuDraft({ copyable: true }) })
    await user.click(copyItem())
    expect(props.onCopySelection).toHaveBeenCalledTimes(1)
  })

  it('Select all works with nothing selected, and gives focus back to the page', async () => {
    const user = userEvent.setup()
    const { props } = setup({ menu: menuDraft() })
    await user.click(screen.getByRole('menuitem', { name: 'Select all' }))
    expect(props.onSelectAll).toHaveBeenCalledTimes(1)
    expect(props.onCopySelection).not.toHaveBeenCalled()
    expect(props.onMenuClose).toHaveBeenCalledWith(false)
  })

  it('is disabled when the host gave no copy action', () => {
    setup({ menu: menuDraft(ON_WORDS), onCopySelection: undefined })
    expect(copyItem()).toHaveAttribute('aria-disabled', 'true')
  })

  it('in Select mode the menu has no Copy', () => {
    setup({ menu: menuDraft(ON_WORDS), mode: true })
    expect(screen.queryByRole('menuitem', { name: 'Copy' })).not.toBeInTheDocument()
  })
})
