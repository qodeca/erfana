// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The element menu and the live regions (docs/designs/comments/html-preview-comments.md
 * §10.3, §10.9; R-001, R-002, R-013).
 *
 * In Select mode (the default here) the menu is the Select menu; with no prompt
 * wiring it holds the comment items only. Outside Select mode it is the basic
 * menu, Copy only (#530 A6), pinned in `PreviewCommentsLayer.copy.test.tsx`.
 * The rows here are about the comment items, so they read {@link commentItems}.
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INITIAL_PANEL_COMMENT_STATE } from '../../../../stores/usePreviewCommentStore'
import { useOverlayOccluderStore } from '../../../../stores/useOverlayOccluderStore'
import { menuDraft, newRequest, threadsRequest } from './__test-helpers__/commentTestKit'
import { COPY, IDENTITY_COPY } from '../../../Comments/commentCopy'
import { SELECTION_COPY } from '../../../Comments/commentCopyWords'
import { PreviewCommentsLayer, type PreviewCommentsLayerProps } from './PreviewCommentsLayer'
import { TEST_IDS } from '../../../../constants/testids'

/** The menu's comment items: every item but a Copy. */
const commentItems = (): HTMLElement[] =>
  screen.getAllByRole('menuitem').filter(item => item.dataset.testid !== TEST_IDS.CONTEXT_MENU_ITEM_COPY)

function setup(patch: Partial<PreviewCommentsLayerProps> = {}) {
  const props: PreviewCommentsLayerProps = {
    menu: null,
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
    ...patch
  }
  return { props, ...render(<PreviewCommentsLayer {...props} />) }
}

describe('PreviewCommentsLayer', () => {
  let portalRoot: HTMLDivElement
  beforeEach(() => {
    useOverlayOccluderStore.getState().reset()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })
  afterEach(() => portalRoot.remove())

  describe('R-001 the menu holds only "Add comment"', () => {
    it('shows one comment item, focused, in a menu named Element', () => {
      setup({ menu: menuDraft() })
      const menu = screen.getByRole('menu', { name: COPY.menuLabel })
      const items = commentItems()
      expect(items).toHaveLength(1)
      expect(items[0]).toHaveTextContent(COPY.addComment)
      expect(menu).toHaveAttribute('data-testid', 'comment-context-menu')
    })

    it('Enter adds a comment and the menu reports it was chosen', async () => {
      const user = userEvent.setup()
      const draft = menuDraft()
      const { props } = setup({ menu: draft })
      screen.getByTestId('comment-menu-add').focus()
      await user.keyboard('{Enter}')
      expect(props.onAddComment).toHaveBeenCalledWith(draft)
      expect(props.onMenuClose).toHaveBeenCalledWith(true)
    })

    it('holds no Copy in Select mode (#530): the arrows stay on Add comment', async () => {
      const user = userEvent.setup()
      setup({ menu: menuDraft() })
      const item = screen.getByTestId('comment-menu-add')
      expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeNull()
      item.focus()
      await user.keyboard('{ArrowDown}')
      expect(item).toHaveFocus()
      await user.keyboard('{ArrowUp}')
      expect(item).toHaveFocus()
    })

    it('Esc closes without choosing', async () => {
      const user = userEvent.setup()
      const { props } = setup({ menu: menuDraft() })
      screen.getByTestId('comment-menu-add').focus()
      await user.keyboard('{Escape}')
      expect(props.onMenuClose).toHaveBeenCalledWith(false)
      expect(props.onAddComment).not.toHaveBeenCalled()
    })

  })

  // Owner, 2026-12-14 (#530): wherever a comment cannot be saved, Add comment is greyed out with NO reason line.
  describe('Add comment that cannot be saved: greyed out, no reason line (HTML)', () => {
    const NO_DRAFT = { draftToken: undefined, draftKey: undefined, target: undefined }
    const WORDS = { selection: true as const }

    /** The one comment item: Add comment, disabled, named by its label alone, with no reason line. */
    async function expectGreyedOut(props: PreviewCommentsLayerProps): Promise<void> {
      const items = commentItems()
      expect(items.map(item => item.textContent)).toEqual([COPY.addComment])
      expect(items[0]).toHaveAttribute('aria-disabled', 'true')
      expect(items[0]).toHaveAccessibleName(COPY.addComment)
      expect(items[0]).not.toHaveAttribute('aria-describedby')
      expect(screen.queryByTestId(TEST_IDS.COMMENT_MENU_REASON)).toBeNull()
      await userEvent.setup().click(items[0])
      expect(props.onAddComment).not.toHaveBeenCalled()
    }

    it.each([
      ['a read-only file (M-05)', { reason: 'conflict-markers' as const }],
      ['a broken comment in the file (M-06), on a selection', { ...WORDS, reason: 'unterminated-block' as const }],
      ['a part of the page that cannot hold a comment (M-08)', { kind: 'open' as const, reason: 'not-commentable' as const }],
      ['a script-made element main could not find in the file (no reason sent)', { ...WORDS }]
    ])('on %s', async (_case, patch) => {
      const { props } = setup({ menu: menuDraft({ ...NO_DRAFT, ...patch }) })
      await expectGreyedOut(props)
    })

    it('M-10 comments unavailable for this file: even a draft main minted is greyed out', async () => {
      const { props } = setup({ menu: menuDraft(), unavailable: 'too-large' })
      await expectGreyedOut(props)
    })

    it('a writable file keeps Add comment enabled', () => {
      setup({ menu: menuDraft(), unavailable: null })
      const [item] = commentItems()
      expect(item).not.toHaveAttribute('aria-disabled')
      expect(item).not.toHaveAttribute('aria-describedby')
    })

    it('outside Select mode there is no comment item at all – the basic menu (#530 A6)', () => {
      setup({ menu: menuDraft({ ...NO_DRAFT, reason: 'conflict-markers' }), mode: false })
      expect(commentItems()).toEqual([])
      expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU_ITEM_COPY)).toBeInTheDocument()
    })
  })

  describe('OD-01 024-AC-004 the menu matrix in the HTML Preview', () => {
    const WORDS = { text: 'We ship the beta to ten customers', start: 20, end: 33, cut: false }

    it('M-01 A6 outside Select mode no comment item is offered: the basic menu (#530 replaces OD-01 "Comment on section")', () => {
      setup({ menu: menuDraft(), mode: false })
      expect(screen.getByRole('menu', { name: 'Preview actions' })).toBeVisible()
      expect(commentItems()).toHaveLength(0)
    })

    it('M-03 in comment mode without a selection the one comment item is "Add comment", on the picked element', async () => {
      const user = userEvent.setup()
      const draft = menuDraft()
      const { props } = setup({ menu: draft, mode: true })
      expect(screen.getByRole('menu', { name: COPY.menuLabel })).toBeVisible()
      const items = commentItems()
      expect(items.map(item => item.textContent)).toEqual([COPY.addComment])
      expect(items[0]).not.toHaveAttribute('aria-disabled')
      await user.click(items[0])
      expect(props.onAddComment).toHaveBeenCalledWith(draft)
      expect(props.onMenuClose).toHaveBeenCalledWith(true)
    })

    it('#530 the Select menu\'s accessible name is the element\'s kind and name when the pick carried them; a selection menu keeps its own', () => {
      const { unmount } = setup({ menu: menuDraft({ label: 'Button “Dark mode”' }), mode: true })
      expect(screen.getByRole('menu', { name: 'Button “Dark mode”' })).toBeVisible()
      unmount()
      setup({ menu: menuDraft({ label: 'Button “Dark mode”', selection: true, words: WORDS }), mode: true })
      expect(screen.getByRole('menu', { name: SELECTION_COPY.menuLabel })).toBeVisible()
    })

    it('#530 outside Select mode the basic menu keeps its name, label or not', () => {
      setup({ menu: menuDraft({ label: 'Button “Dark mode”' }), mode: false })
      expect(screen.getByRole('menu', { name: 'Preview actions' })).toBeVisible()
    })

    it('M-04 T14 (HTML) on a selection: one comment item, Add comment, on the selected words, in a menu named Selection (#530 replaces the two items)', async () => {
      const user = userEvent.setup()
      const draft = menuDraft({ selection: true, words: WORDS })
      const { props } = setup({ menu: draft, mode: true })
      expect(screen.getByRole('menu', { name: SELECTION_COPY.menuLabel })).toBeVisible()
      const items = commentItems()
      expect(items.map(item => item.textContent)).toEqual([COPY.addComment])
      await user.click(items[0])
      expect(props.onAddComment).toHaveBeenCalledExactlyOnceWith(draft, 'words')
    })
  })

  describe('R-002 occluder', () => {
    it('is registered while the menu is open and released on close and unmount', () => {
      const { rerender, props, unmount } = setup({ menu: menuDraft() })
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
      rerender(<PreviewCommentsLayer {...props} menu={null} />)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      rerender(<PreviewCommentsLayer {...props} menu={menuDraft()} />)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
      unmount()
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('is held by the comment window too', () => {
      const { rerender, props } = setup({ request: newRequest() })
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
      rerender(<PreviewCommentsLayer {...props} request={null} />)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })
  })

  it('R-013 #530 carries one polite live region, and no assertive one', () => {
    setup({ polite: 'Comment saved to index.html.' })
    expect(screen.getByTestId('comment-announce')).toHaveTextContent('Comment saved to index.html.')
    expect(screen.getByTestId('comment-announce')).toHaveAttribute('aria-live', 'polite')
    expect(document.querySelectorAll('[aria-live="assertive"], [role="alert"]')).toHaveLength(0)
  })

  it('opens the comment window for a request, keyed by draft', () => {
    setup({ request: newRequest() })
    expect(screen.getByTestId('comment-window')).toBeVisible()
  })

  it('C-04 (HTML) the first comment shows the one notice for both previews; once seen in either preview it is not shown again', () => {
    const { unmount } = setup({ request: newRequest(), identity: { authorName: 'Ada', identityNoticeSeen: false } })
    const dialog = screen.getByRole('dialog', { name: IDENTITY_COPY.title })
    expect(dialog).toHaveTextContent(IDENTITY_COPY.notice)
    // The notice is about files, not pages, and names the HTML-only risk as an extra.
    expect(IDENTITY_COPY.notice).toMatch(/^Erfana saves your name in the file next to each comment\./)
    expect(IDENTITY_COPY.notice).toMatch(/Scripts on HTML pages can read them too\./)
    unmount()
    // `identityNoticeSeen` is one global flag: a first comment in the Markdown Preview sets it for this preview too.
    setup({ request: newRequest(), identity: { authorName: 'Ada', identityNoticeSeen: true } })
    expect(screen.queryByText(IDENTITY_COPY.notice)).toBeNull()
    expect(screen.queryByTestId('comment-identity-name')).toBeNull()
  })

  it('opens the threads window for a pin', () => {
    setup({ request: threadsRequest(), list: { status: 'loading', files: [] } })
    expect(screen.getByTestId('comment-window')).toHaveAttribute('data-view', 'threads')
  })
})
