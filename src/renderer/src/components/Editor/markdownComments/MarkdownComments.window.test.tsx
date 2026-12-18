// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Markdown host's wiring of the comment window and of the marks it draws
 * into the content (spec 024 commit 14): the centred dialog (#530 slice 7, was the C-18 dock), the reveal of a
 * stepped-to thread (C-13), the parent retarget and the known refusal
 * (C-19.3, W-07, W-08), the draft keep-alive (C-14.2), words dropped said
 * once (024-FR-004), the Changed state on icons and words (C-06), and
 * `aria-details` (C-11) – the real preview, host and window, with only the
 * bridge mocked.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../../../shared/errors'
import type { ThreadPlacement } from '../../../../../shared/ipc/file-comment-schema'
import { editorSaveRegistry } from '../../../services/editorSaveRegistry'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TEST_IDS } from '../../../constants/testids'
import { CHANGE_MARK_COPY, MARKDOWN_WORDS, SELECTION_COPY } from '../../Comments/commentCopyWords'
import { COMMENT_CHANGED_HIGHLIGHT, COMMENT_HIGHLIGHT } from '../../Comments/overlay/commentHighlights'
import { DRAFT_REFRESH_MS } from '../../Comments/overlay/hostWindow'
import { DRAFT_TOKEN, FILE_PATH, Harness, PANEL_ID, addCommentOn, fileView, findCommentDialog, installApi, resetStores, setSettings, thread, wordsMenuOn, type FileCommentsMock } from './__test-utils__/harness'

const DOC = [
  '# Plan',
  '',
  'We ship the beta to ten customers by Friday.',
  '',
  '- Run the load test against staging.',
  '- two',
  '',
  '<!-- START toc -->',
  '',
  'Generated line.',
  '',
  '<!-- END toc -->',
  ''
].join('\n')

const WORDS: ThreadPlacement = { threadKey: 'w1', line: 3, tag: 'p', sel: { exact: 'ten customers', prefix: 'beta to ', suffix: ' by' } }
const ON_ITEM: ThreadPlacement = { threadKey: 't1', line: 6, tag: 'li' }

const content = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture) .markdown-preview-content')!
const scroller = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture)')!
const paragraph = (line = 3): HTMLElement => content().querySelector<HTMLElement>(`p[data-line-start="${line}"]`)!
const listItem = (line: number): HTMLElement => content().querySelector<HTMLElement>(`li[data-line-start="${line}"]`)!
const modeTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
const polite = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_ANNOUNCE)

/** Every element is drawn; every box is the pane's, except `away`, which sits below it (the pane is 600 × 400). */
function boxesWith(away: () => Element | null): void {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => [new DOMRect(0, 0, 1, 1)] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this === away() ? new DOMRect(0, 900, 600, 20) : new DOMRect(0, 0, 600, 400)
  })
}

describe('Markdown Preview comments – the window and the content marks', () => {
  let api: FileCommentsMock
  let portalRoot: HTMLDivElement
  let unregister: () => void

  beforeEach(() => {
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    Element.prototype.scrollIntoView ??= vi.fn()
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    // The selection is drawn over the whole preview: a right-click counts only on its lines (I-22).
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(-1, -1, 10_000, 10_000)] as unknown as DOMRectList)
    resetStores()
    api = installApi(fileView([thread('t1', 6, 'li'), thread('w1', 3, 'p')]), [ON_ITEM, WORDS])
    setSettings()
    const panel = { id: PANEL_ID, params: { filePath: FILE_PATH }, view: { contentComponent: 'editor' }, api: { setActive: vi.fn() } }
    unregister = editorSaveRegistry.register(PANEL_ID, { save: vi.fn(async () => true), hasConflict: () => false, holdAutosave: vi.fn(() => () => {}) })
    useProjectStore.setState({
      dockviewApi: { panels: [panel], getPanel: (id: string) => (id === PANEL_ID ? panel : undefined) } as unknown as DockviewApi,
      dirtyPanelIds: new Set()
    })
  })
  afterEach(() => {
    window.getSelection()?.removeAllRanges()
    portalRoot.remove()
    unregister()
    useProjectStore.setState({ dockviewApi: null, dirtyPanelIds: new Set() })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function ready(): Promise<void> {
    render(<Harness content={DOC} />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)).toHaveAccessibleName(/^2 comments/))
  }

  async function newCommentOn(user: ReturnType<typeof userEvent.setup>, target: HTMLElement, name: string): Promise<HTMLElement> {
    await user.click(modeTool())
    // #509 D17: the click opens the Select menu; its Add comment opens the window.
    await addCommentOn(user, target)
    return findCommentDialog('new', name)
  }

  describe('#530 slice 7 (Markdown) the comment window is the centred modal dialog', () => {
    it('#530 A8 (Markdown) a new comment opens as the modal prompt dialog, and a scroll neither moves nor folds it', async () => {
      const user = userEvent.setup()
      await ready()
      const dialog = await newCommentOn(user, listItem(5), 'List item')
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect(dialog).toHaveClass('dialog-prompt')
      const style = screen.getByTestId(TEST_IDS.COMMENT_WINDOW).getAttribute('style')
      boxesWith(() => listItem(5))
      fireEvent(window, new Event('resize'))
      fireEvent.scroll(scroller())
      expect(screen.getByTestId(TEST_IDS.COMMENT_WINDOW).getAttribute('style')).toBe(style)
      expect(dialog).toBeVisible()
    })

    it("#530 A9 (Markdown) a thread's dialog takes focus, keeps Tab inside, and Esc hands focus back to the icon it was opened from", async () => {
      const user = userEvent.setup()
      // #509 D17: in Select mode a click on the block opens the menu; its thread opens from its icon. Icons are placed
      // from the boxes read at render, so the boxes get a size before the first render: set later, they show only if
      // a redraw happens to come after them.
      boxesWith(() => null)
      await ready()
      await user.click(modeTool())
      const opener = await screen.findByRole('button', { name: /on list item, line 6/ })
      await user.click(opener)
      const dialog = await findCommentDialog('threads', 'List item')
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
      for (let i = 0; i < 12; i++) await user.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Comment thread' })).toBeNull())
      await waitFor(() => expect(opener).toHaveFocus())
    })
  })

  it('C-13 (Markdown) stepping to the next comment brings its block into view', async () => {
    const user = userEvent.setup()
    // #509 D17: the thread opens from its icon, placed from the boxes read at render (see #530 slice 7 above).
    boxesWith(() => null)
    await ready()
    await user.click(modeTool())
    await user.click(await screen.findByRole('button', { name: /on list item, line 6/ }))
    await findCommentDialog('threads', 'List item')
    const revealed = vi.spyOn(paragraph(), 'scrollIntoView')
    const next = screen.queryByTestId(TEST_IDS.COMMENT_STEP_NEXT) ?? screen.getByTestId(TEST_IDS.COMMENT_STEP_PREVIOUS)
    await user.click(next)
    await waitFor(() => expect(revealed).toHaveBeenCalled())
  })

  describe('C-13 (Markdown) the step keys with focus in the preview', () => {
    const altF9 = (shift = false): void => {
      fireEvent.keyDown(scroller(), { key: 'F9', code: 'F9', altKey: true, shiftKey: shift })
    }

    it('024-AC-019 C-13 (Markdown) Alt+F9 in the preview opens the first open comment, brings its block into view and says where it landed', async () => {
      await ready()
      const revealed = vi.spyOn(listItem(6), 'scrollIntoView')
      scroller().focus()
      altF9()
      await findCommentDialog('threads', 'List item')
      expect(revealed).toHaveBeenCalled()
      await waitFor(() => expect(polite()).toHaveTextContent('Comment 1 of 2, on list item, line 6.'))
    })

    it('024-AC-019 C-13 (Markdown) with the window open, Alt+F9 and Alt+Shift+F9 in the preview step the window itself', async () => {
      await ready()
      altF9(true)
      await findCommentDialog('threads', 'Paragraph')
      altF9()
      await findCommentDialog('threads', 'List item')
      await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_WINDOW_POLITE)).toHaveTextContent('Comment 1 of 2, on list item, line 6.'))
    })

    it('024-AC-019 C-13 (Markdown) any other F9 press is left to the preview', async () => {
      await ready()
      fireEvent.keyDown(scroller(), { key: 'F9', code: 'F9' })
      fireEvent.keyDown(scroller(), { key: 'F9', code: 'F9', altKey: true, ctrlKey: true })
      await act(async () => {})
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  describe('C-19 (Markdown) refusals the window can act on', () => {
    it('C-19 (Markdown) W-07 a render-check refusal offers the whole list, which opens a new comment on it', async () => {
      const user = userEvent.setup()
      api.save.mockResolvedValueOnce({ ok: false, code: ErrorCode.COMMENT_RENDER_CHANGED, reason: 'render-changed' } as never)
      await ready()
      await newCommentOn(user, listItem(5), 'List item')
      await user.type(await screen.findByTestId('comment-new-field'), 'Too narrow')
      await user.click(screen.getByTestId('comment-save'))
      await user.click(await screen.findByRole('button', { name: /Comment on the whole list/ }))
      expect(await findCommentDialog('new', 'List')).toBeVisible()
      expect(api.openDraft).toHaveBeenCalledTimes(2)
    })

    it('C-19 (Markdown) W-08 a block inside a generated region opens with the refusal and Save blocked, before anything is typed', async () => {
      const user = userEvent.setup()
      // Main's parse decides (§ 8 C19): its answer to the draft opened with the pick carries the refusal.
      api.openDraft.mockImplementation(async (request: { target?: { lineStart: number } }) =>
        request.target?.lineStart === 10 ? { ok: true, draftToken: DRAFT_TOKEN, refused: 'generated-region' } : { ok: true, draftToken: DRAFT_TOKEN }
      )
      await ready()
      const dialog = await newCommentOn(user, paragraph(10), 'Paragraph')
      expect(api.openDraft).toHaveBeenCalledWith({ panelId: PANEL_ID, filePath: FILE_PATH, target: expect.objectContaining({ lineStart: 10, tag: 'p' }) })
      expect(dialog).toHaveTextContent(MARKDOWN_WORDS.saveFailure(ErrorCode.COMMENT_TARGET_MOVED, 'notes.md', 'p', 'generated-region').text)
      await user.type(await screen.findByTestId('comment-new-field'), 'Edit the generator')
      await user.click(screen.getByTestId('comment-save'))
      expect(api.save).not.toHaveBeenCalled()
    })
  })

  it('C-14 (Markdown) a window left open past the draft lifetime saves with a renewed draft, not an expired one', async () => {
    const user = userEvent.setup()
    const renewed = 'f'.repeat(32)
    await ready()
    await newCommentOn(user, listItem(5), 'List item')
    await user.type(await screen.findByTestId('comment-new-field'), 'Still here')
    api.openDraft.mockResolvedValue({ ok: true, draftToken: renewed })
    const start = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(start + DRAFT_REFRESH_MS * 3)
    await user.click(screen.getByTestId('comment-save'))
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1))
    expect(api.save.mock.calls[0][0]).toMatchObject({ op: 'add', draftToken: renewed })
    expect(renewed).not.toBe(DRAFT_TOKEN)
  })

  it('024-FR-004 (Markdown) words main dropped are said by the window, and the host does not say them again', async () => {
    const user = userEvent.setup()
    api.save.mockResolvedValue({ ok: true, threadKey: 'saved', wordsDropped: true } as never)
    await ready()
    // #530: comments are added in Select mode, through the Select menu's Add comment – a drag selects the words,
    // and their "…" bubble opens the menu (owner decisions 2026-12-16).
    await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE))
    await wordsMenuOn(user, paragraph(), () => {
      const range = document.createRange()
      const text = paragraph().firstChild!
      range.setStart(text, 9)
      range.setEnd(text, 13)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
    })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    api.list.mockResolvedValue({ ok: true, file: fileView([thread('saved', 3, 'p')]), placements: [{ threadKey: 'saved', line: 3, tag: 'p' }] })
    await user.type(await screen.findByTestId('comment-new-field'), 'Which beta?')
    await user.click(screen.getByTestId('comment-save'))
    // D-16: the Markdown window says the HTML window's sentence, with the target's kind.
    const shown = SELECTION_COPY.wordsNotInFile('paragraph')
    const dropped = SELECTION_COPY.wordsDropped('paragraph')
    await waitFor(() => expect(document.body).toHaveTextContent(shown))
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1))
    await act(async () => {})
    expect(polite()).not.toHaveTextContent(dropped)
    expect(polite()).not.toHaveTextContent(shown)
  })

  describe('C-06 (Markdown) the Changed state on the page', () => {
    const changed = { state: 'changed' as const, was: 'Run the load test.', now: 'two' }

    it('C-06 (Markdown) a Changed thread notches its icon and says so in its name', async () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))
      api.list.mockResolvedValue({ ok: true, file: fileView([thread('t1', 6, 'li', { change: changed }), thread('w1', 3, 'p')]), placements: [ON_ITEM, WORDS] })
      await ready()
      const icons = await screen.findAllByTestId(TEST_IDS.COMMENT_HOST_ICON)
      const item = icons.find(icon => icon.getAttribute('aria-label')?.includes('list item'))!
      const words = icons.find(icon => icon.getAttribute('aria-label')?.includes('paragraph'))!
      expect(item).toHaveAccessibleName(CHANGE_MARK_COPY.iconName(1, 'list item', 6, 1))
      expect(item).toHaveClass('erf-comment-host__icon--changed')
      expect(words).not.toHaveClass('erf-comment-host__icon--changed')
    })

    it("C-06 (Markdown) a Changed selection comment's words wear the dashed changed mark", async () => {
      const set = vi.fn()
      class FakeHighlight {
        readonly ranges: Range[]
        priority = 0
        constructor(...ranges: Range[]) {
          this.ranges = ranges
        }
      }
      vi.stubGlobal('Highlight', FakeHighlight)
      vi.stubGlobal('CSS', { highlights: { set, delete: vi.fn() } })
      const wordsChanged = { state: 'changed' as const, was: 'We ship the beta.', now: 'We ship the beta to ten customers by Friday.' }
      api.list.mockResolvedValue({ ok: true, file: fileView([thread('t1', 6, 'li'), thread('w1', 3, 'p', { change: wordsChanged })]), placements: [ON_ITEM, WORDS] })
      await ready()
      const paintedAs = (name: string): string[] =>
        ((set.mock.calls.filter(([painted]) => painted === name).at(-1)?.[1] as FakeHighlight | undefined)?.ranges ?? []).map(r => r.toString())
      await waitFor(() => expect(paintedAs(COMMENT_CHANGED_HIGHLIGHT)).toEqual(['ten customers']))
      expect(paintedAs(COMMENT_HIGHLIGHT)).toEqual([])
      const css = (await import('node:fs')).readFileSync(
        (await import('node:path')).resolve(__dirname, '../../Comments/overlay/CommentOverlayLayer.css'),
        'utf8'
      )
      expect(css).toMatch(/::highlight\(erf-comment-changed\) \{\s*text-decoration-style: dashed;/)
    })
  })

  describe('C-11 (Markdown) aria-details', () => {
    it('C-11 (Markdown) aria-details points each commented block at its icon, and goes when the icons are hidden', async () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))
      const user = userEvent.setup()
      await ready()
      const icons = await screen.findAllByTestId(TEST_IDS.COMMENT_HOST_ICON)
      const item = icons.find(icon => icon.getAttribute('aria-label')?.includes('list item'))!
      await waitFor(() => expect(listItem(6).getAttribute('aria-details')).toBe(item.id))
      expect(item.id).not.toBe('')
      expect(document.getElementById(paragraph().getAttribute('aria-details')!)).toHaveAttribute('data-testid', TEST_IDS.COMMENT_HOST_ICON)
      expect(listItem(5).hasAttribute('aria-details')).toBe(false)
      await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
      await user.click(await screen.findByRole('checkbox', { name: 'Show comment icons and underlines' }))
      await waitFor(() => expect(listItem(6).hasAttribute('aria-details')).toBe(false))
      expect(content().querySelector('[data-erf-comment-details]')).toBeNull()
    })

    it('024-AC-032 (Markdown) a copy of commented content carries no comment attribute', async () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))
      await ready()
      await waitFor(() => expect(listItem(6).hasAttribute('aria-details')).toBe(true))
      const range = document.createRange()
      range.selectNodeContents(content())
      window.getSelection()!.addRange(range)
      const data = new Map<string, string>()
      const event = new Event('copy', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, value: string) => data.set(type, value) } })
      content().dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(data.get('text/html')).toContain('Run the load test')
      expect(data.get('text/html')).not.toMatch(/aria-details|data-erf-comment|tabindex/)
    })
  })
})
