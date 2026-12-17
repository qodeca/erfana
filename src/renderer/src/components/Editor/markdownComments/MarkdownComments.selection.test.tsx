// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Selection comments in the Markdown Preview (spec 024 commit 14,
 * 024-FR-004, 024-AC-005): the real preview, host, menu and window, with
 * only the bridge mocked. A selection is set on the rendered DOM the way a
 * drag leaves it.
 *
 * Menu-matrix rows covered here (024-AC-035): M-12, M-14, M-16, M-19, M-21 –
 * as #530 reshaped them: comments are added in Select mode only, through the
 * Select menu's one "Add comment" (on the selection when there is one); outside
 * the mode a right-click shows the basic menu, Copy and Select all.
 * Also the Markdown focus model's selection steps (C-08.2, C-08.5) and the
 * owner decisions that hold in this preview (OD-02, OD-03, OD-08).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SEL_EXACT_MAX_CHARS } from '../../../../../shared/comments/anchorSel'
import { editorSaveRegistry } from '../../../services/editorSaveRegistry'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TEST_IDS } from '../../../constants/testids'
import { SELECTION_COPY } from '../../Comments/commentCopyWords'
import { COMMENT_HIGHLIGHT, COMMENT_HIGHLIGHT_PRIORITY } from '../../Comments/overlay/commentHighlights'
import { SELECTION_BUTTON_DELAY_MS } from '../../../../../shared/comments/overlayCore/selectionRules'
import * as COPY_MODULE from '../../Comments/commentCopy'
import * as WORDS_MODULE from '../../Comments/commentCopyWords'
import { addCommentOn, FILE_PATH, Harness, PANEL_ID, fileView, findCommentDialog, installApi, resetStores, setSettings, thread, type FileCommentsMock } from './__test-utils__/harness'

const LONG = `Long ${'words to review '.repeat(16)}end.`
const DOC = [
  '---',
  'title: Notes',
  '---',
  '# Plan',
  '',
  'We ship the beta to ten customers by Friday.',
  '',
  '- Run the load test against staging.',
  '- two',
  '',
  LONG,
  '',
  'Second paragraph here.',
  ''
].join('\n')

const content = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture) .markdown-preview-content')!
const block = (selector: string): HTMLElement => content().querySelector<HTMLElement>(selector)!
const paragraph = (): HTMLElement => block('p[data-line-start="6"]')
const modeTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
const polite = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_ANNOUNCE)

/** The boundary point `offset` characters into `el`'s text. */
function point(el: Node, offset: number): [Node, number] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let left = offset
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = (node as Text).data.length
    if (left <= length) return [node, left]
    left -= length
  }
  throw new Error('offset past the text')
}

/** Select from `from` characters into `start` to `to` characters into `end` (default: the same element). */
function select(start: HTMLElement, from: number, to: number, end: HTMLElement = start): void {
  const range = document.createRange()
  range.setStart(...point(start, from))
  range.setEnd(...point(end, to))
  const selection = window.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Select the first occurrence of `words` in `el`. */
function selectWords(el: HTMLElement, words: string): void {
  const at = el.textContent!.indexOf(words)
  select(el, at, at + words.length)
}

function itemsOf(menu: HTMLElement): string[] {
  return within(menu)
    .getAllByRole('menuitem')
    .map(el => el.querySelector('.context-menu-label')?.textContent ?? el.textContent ?? '')
}

describe('Markdown Preview selection comments (024-AC-005)', () => {
  let api: FileCommentsMock
  let portalRoot: HTMLDivElement
  let unregister: () => void

  beforeEach(() => {
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    Element.prototype.scrollIntoView ??= vi.fn()
    // jsdom has no layout for ranges; the preview's own mouse-up reads one.
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    // The selection is drawn over the whole preview: a right-click counts only on its lines (I-22).
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(-1, -1, 10_000, 10_000)] as unknown as DOMRectList)
    resetStores()
    api = installApi(fileView([thread('t1', 9, 'li')]), [{ threadKey: 't1', line: 9, tag: 'li' }])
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
  }

  async function saveTyped(user: ReturnType<typeof userEvent.setup>, text: string): Promise<Record<string, unknown>> {
    await user.type(await screen.findByTestId('comment-new-field'), text)
    await user.click(screen.getByTestId('comment-save'))
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1))
    return api.save.mock.calls[0][0] as Record<string, unknown>
  }

  it('K-11 in comment mode a key acts on what is outlined: after moving off the words, the menu is the outlined target’s', async () => {
    const user = userEvent.setup()
    await ready()
    selectWords(paragraph(), 'ten customers by')
    await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
    await waitFor(() => expect(paragraph()).toHaveFocus())
    await user.keyboard('{Tab}{Shift>}{F10}{/Shift}')
    // #509 D17: the Select menu is the preview's menu – comment items, then the prompts.
    const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(menu).not.toHaveAccessibleName(SELECTION_COPY.menuLabel)
    // The outlined target's name, as the mode tab says it – not the words.
    expect(menu.getAttribute('aria-label')).toMatch(/, line \d+$/)
  })

  it('024-AC-005 (a) M-12 #530: in Select mode, three words, right-click, Add comment saves them as anchor.sel on the paragraph', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    selectWords(paragraph(), 'ten customers by')
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    const menu = await screen.findByRole('menu', { name: SELECTION_COPY.menuLabel })
    // T14: one comment item, on the selection – no "Comment on the whole paragraph", no Copy.
    expect(itemsOf(menu)).toEqual(['Add comment', 'Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])

    await user.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(await findCommentDialog('new', 'Paragraph')).toBeVisible()
    expect(screen.getByTestId(TEST_IDS.COMMENT_WORDS)).toHaveTextContent(SELECTION_COPY.result('ten customers by'))
    const saved = await saveTyped(user, 'Say which ten')
    expect(saved).toMatchObject({
      target: { lineStart: 6, tag: 'p' },
      sel: { exact: 'ten customers by', prefix: 'We ship the beta to ', suffix: ' Friday.' }
    })
  })

  it('024-AC-005 (a) M-12: a press outside the selection menu closes it, however soon after it opened', async () => {
    await ready()
    // The clock stands still: the press comes in the same millisecond the menu opened (a fast
    // machine's test click – the macOS run's menu stayed open).
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    await userEvent.setup().click(modeTool())
    selectWords(paragraph(), 'ten customers by')
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    await screen.findByRole('menu', { name: SELECTION_COPY.menuLabel })
    fireEvent.pointerDown(paragraph(), { button: 0 })
    fireEvent.mouseDown(paragraph(), { button: 0 })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('024-AC-005 (b) M-14: in Select mode a drag selects words in a list item instead of opening the menu; the menu offers the comment items first, then the prompts', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    const item = block('li[data-line-start="8"]')
    fireEvent.mouseDown(item, { button: 0, clientX: 10, clientY: 10 })
    selectWords(item, 'load test')
    fireEvent.mouseUp(item, { button: 0, clientX: 80, clientY: 10 })
    fireEvent.click(item, { button: 0, clientX: 80, clientY: 10 })
    expect(screen.queryByTestId('comment-window')).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.contextMenu(item, { clientX: 10, clientY: 10 })
    // #509 D17 reverses R-13: the prompts follow the comment items in Select mode too.
    const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    // #530: Add comment (on the words), then the shared four and Visualize; no Copy.
    expect(itemsOf(menu)).toEqual(['Add comment', 'Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])
    await user.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_ADD))
    const saved = await saveTyped(user, 'Which staging?')
    expect(saved).toMatchObject({ target: { lineStart: 8, tag: 'li' }, sel: { exact: 'load test' } })
  })

  it('024-AC-005 (c): Add comment from a heading\'s Select menu comments on it, with no words', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    await addCommentOn(user, block('h1'))
    const saved = await saveTyped(user, 'Rename')
    expect(saved).toMatchObject({ target: { tag: 'h1' } })
    expect(saved).not.toHaveProperty('sel')
  })

  it('024-AC-005 (d): 250 selected characters are cut at 200, and the notice shows outside the quote', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    const long = block('p[data-line-start="11"]')
    select(long, 0, 250)
    fireEvent.contextMenu(long, { clientX: 10, clientY: 10 })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    const notice = await screen.findByText(SELECTION_COPY.cut(SEL_EXACT_MAX_CHARS))
    expect(screen.getByTestId(TEST_IDS.COMMENT_WORDS)).not.toContainElement(notice)
    const saved = await saveTyped(user, 'Too long')
    expect([...(saved.sel as { exact: string }).exact].length).toBeLessThanOrEqual(SEL_EXACT_MAX_CHARS)
  })

  it('024-AC-005 (e): with the keyboard only, Comment on specific words chooses words in the field and saves them', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    await addCommentOn(user, paragraph())
    await findCommentDialog('new', 'Paragraph')
    const toggle = screen.getByTestId(TEST_IDS.COMMENT_NARROW_TOGGLE)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    const field = screen.getByRole('textbox', { name: SELECTION_COPY.narrowLabel('paragraph', 6) })
    expect(field).toHaveAttribute('readonly')
    expect(field).toHaveValue('We ship the beta to ten customers by Friday.')
    act(() => {
      ;(field as HTMLTextAreaElement).setSelectionRange(8, 16)
      fireEvent.select(field)
    })
    expect(screen.getByTestId(TEST_IDS.COMMENT_NARROW_RESULT)).toHaveTextContent(SELECTION_COPY.result('the beta'))
    const saved = await saveTyped(user, 'Name it')
    expect(saved).toMatchObject({ sel: { exact: 'the beta', prefix: 'We ship ', suffix: ' to ten customers by Friday.' } })
  })

  it('024-AC-005 (f) M-19 M-21 #530: a selection in the frontmatter – outside Select mode the basic menu; in it Add comment greyed out with no reason line, and nothing is written', async () => {
    const user = userEvent.setup()
    await ready()
    const frontmatter = block('.frontmatter-wrapper, .frontmatter-error-wrapper')
    select(frontmatter, 0, 5)
    fireEvent.contextMenu(frontmatter, { clientX: 10, clientY: 10 })
    const basic = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(itemsOf(basic)).toEqual(['Copy', 'Select all'])
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    await user.click(modeTool())
    select(frontmatter, 0, 5)
    fireEvent.contextMenu(frontmatter, { clientX: 10, clientY: 10 })
    const inMode = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(itemsOf(inMode)).toEqual(['Add comment', 'Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])
    const item = within(inMode).getByTestId(TEST_IDS.COMMENT_MENU_ADD)
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).not.toHaveAttribute('aria-describedby')
    expect(within(inMode).queryByTestId(TEST_IDS.COMMENT_MENU_REASON)).toBeNull()
    await user.click(item)
    expect(screen.queryByTestId('comment-window')).toBeNull()
    expect(api.openDraft).not.toHaveBeenCalled()
    expect(api.save).not.toHaveBeenCalled()
  })

  it('024-AC-005 (g) M-16 #530: in a read-only file Select mode stays off, and a right-click on words shows the basic menu – no comment item', async () => {
    api.list.mockResolvedValue({ ok: true, file: fileView([], { writable: false, readOnlyReason: 'link' }), placements: [] })
    await ready()
    await waitFor(() => expect(modeTool()).toHaveAttribute('aria-disabled', 'true'))
    selectWords(paragraph(), 'beta')
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(itemsOf(menu)).toEqual(['Copy', 'Select all'])
    expect(within(menu).getByRole('menuitem', { name: 'Copy' })).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByTestId(TEST_IDS.COMMENT_MENU_ADD)).toBeNull()
    expect(api.openDraft).not.toHaveBeenCalled()
  })

  it('024-AC-005 (h): a drag from the end of one paragraph into the next saves on the first, with the cut notice', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    const first = paragraph()
    const next = block('li[data-line-start="8"]')
    select(first, first.textContent!.indexOf('by Friday'), 3, next)
    fireEvent.contextMenu(first, { clientX: 10, clientY: 10 })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(await screen.findByText(SELECTION_COPY.crossed('paragraph'))).toBeVisible()
    const saved = await saveTyped(user, 'Date')
    expect(saved).toMatchObject({ target: { lineStart: 6, tag: 'p' }, sel: { exact: 'by Friday.' } })
  })

  it('I-16 a drag across two list items goes to the list, with no cut notice', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    select(block('li[data-line-start="8"]'), 2, 3, block('li[data-line-start="9"]'))
    fireEvent.contextMenu(block('li[data-line-start="8"]'), { clientX: 10, clientY: 10 })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(await findCommentDialog('new', 'List')).toBeVisible()
    expect(screen.queryByText(SELECTION_COPY.crossed('list item'))).toBeNull()
    const saved = await saveTyped(user, 'Both')
    expect(saved).toMatchObject({ target: { tag: 'ul' } })
  })

  it('024-AC-005 (i): a selection of only spaces is refused as words – the menu is about the block', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    const text = paragraph().textContent!
    const space = text.indexOf(' ')
    select(paragraph(), space, space + 1)
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(menu).toHaveAccessibleName('Paragraph, line 6')
    await user.click(within(menu).getByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(await findCommentDialog('new', 'Paragraph')).toBeVisible()
    expect(screen.queryByTestId(TEST_IDS.COMMENT_WORDS)).toBeNull()
  })

  it('024-AC-005: a selection equal to the whole paragraph saves a comment on the paragraph, without anchor.sel', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    select(paragraph(), 0, paragraph().textContent!.length)
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(screen.queryByTestId(TEST_IDS.COMMENT_WORDS)).toBeNull()
    const saved = await saveTyped(user, 'All of it')
    expect(saved).not.toHaveProperty('sel')
  })

  it('024-AC-005: words main did not keep are said after the save', async () => {
    const user = userEvent.setup()
    api.save.mockResolvedValue({ ok: true, threadKey: 'saved' })
    await ready()
    await user.click(modeTool())
    selectWords(paragraph(), 'beta')
    fireEvent.contextMenu(paragraph(), { clientX: 10, clientY: 10 })
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
    api.list.mockResolvedValue({ ok: true, file: fileView([thread('saved', 6, 'p')]), placements: [{ threadKey: 'saved', line: 6, tag: 'p' }] })
    await saveTyped(user, 'Which beta?')
    await waitFor(() => expect(polite()).toHaveTextContent(SELECTION_COPY.wordsDropped('paragraph')))
  })

  it('024-AC-005: the words of an open selection comment are marked while they are found; a resolved one is not', async () => {
    api.list.mockResolvedValue({
      ok: true,
      file: fileView([thread('w1', 6, 'p'), thread('w2', 13, 'p', { status: 'resolved' })]),
      placements: [
        { threadKey: 'w1', line: 6, tag: 'p', sel: { exact: 'ten customers', prefix: 'beta to ', suffix: ' by' } },
        { threadKey: 'w2', line: 13, tag: 'p', sel: { exact: 'Second', prefix: '', suffix: ' paragraph' } }
      ]
    })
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
    await ready()
    await waitFor(() => {
      const [name, highlight] = set.mock.calls.at(-1) ?? []
      expect(name).toBe(COMMENT_HIGHLIGHT)
      expect((highlight as FakeHighlight).ranges.map(range => range.toString())).toEqual(['ten customers'])
      expect((highlight as FakeHighlight).priority).toBe(COMMENT_HIGHLIGHT_PRIORITY)
    })
    // Nothing is added to the rendered content: the mark is paint only (024-FR-024).
    expect(paragraph().childElementCount).toBe(0)
  })

  it('024-AC-005 #530 UAT 8, 10: no Comment chip over a selection, in or out of Select mode; in it a click on the words opens the Selection menu, whose Add comment opens the window on them', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(100, 200, 80, 20)] as unknown as DOMRectList)
    const user = userEvent.setup()
    await ready()
    selectWords(paragraph(), 'beta')
    fireEvent.mouseUp(paragraph(), { button: 0 })
    await act(() => new Promise(resolve => setTimeout(resolve, SELECTION_BUTTON_DELAY_MS * 3)))
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()

    await user.click(modeTool())
    selectWords(paragraph(), 'beta')
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()
    // A press on the words keeps them (its default is prevented), and its click opens the menu about them.
    expect(fireEvent.mouseDown(paragraph(), { button: 0, clientX: 120, clientY: 210 })).toBe(false)
    fireEvent.click(paragraph(), { button: 0, clientX: 120, clientY: 210, detail: 1 })
    await screen.findByRole('menu', { name: SELECTION_COPY.menuLabel })
    await user.click(screen.getByTestId(TEST_IDS.COMMENT_MENU_ADD))
    expect(await findCommentDialog('new', 'Paragraph')).toBeVisible()
    expect(screen.getByTestId(TEST_IDS.COMMENT_WORDS)).toHaveTextContent(SELECTION_COPY.result('beta'))
  })
})

describe('comments-v2 owner decisions and the Markdown focus model', () => {
  let api: FileCommentsMock
  let portalRoot: HTMLDivElement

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
    api = installApi(fileView([thread('t1', 6, 'p')]), [
      { threadKey: 't1', line: 6, tag: 'p', sel: { exact: 'ten customers', prefix: 'beta to ', suffix: ' by' } }
    ])
    setSettings()
  })
  afterEach(() => {
    window.getSelection()?.removeAllRanges()
    portalRoot.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('C-08 turning comment mode on from the keyboard focuses the block holding the selection; outside the mode Shift+F10 opens the basic menu, its Copy on the selection', async () => {
    const user = userEvent.setup()
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(40, 120, 60, 18)] as unknown as DOMRectList)
    render(<Harness content={DOC} />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    const item = block('li[data-line-start="8"]')
    act(() => item.closest<HTMLElement>('.markdown-preview')!.focus())
    selectWords(item, 'load test')
    // C-08.5: the menu opens at the selection's last line; #530 A6: outside Select mode it is the basic menu.
    await user.keyboard('{Shift>}{F10}{/Shift}')
    const basic = await screen.findByRole('menu', { name: 'Preview actions' })
    expect(basic).toBeVisible()
    expect(within(basic).getByRole('menuitem', { name: 'Copy' })).not.toHaveAttribute('aria-disabled')
    expect(within(basic).queryByTestId(TEST_IDS.COMMENT_MENU_ADD)).toBeNull()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    selectWords(item, 'load test')
    // C-08.2: the mode shortcut moves focus to the block that holds the selection, not the first block in view.
    await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
    expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(item).toHaveFocus())
    expect(item).toHaveAttribute('tabindex', '-1')
  })

  it('OD-03 nothing at all in the Markdown editor and split views: no tools, icons, marks, count or menu items', () => {
    const set = vi.fn()
    vi.stubGlobal('Highlight', class {
      priority = 0
    })
    vi.stubGlobal('CSS', { highlights: { set, delete: vi.fn() } })
    const view = render(<Harness content={DOC} viewMode="editor" />)
    for (const mode of ['editor', 'split'] as const) {
      view.rerender(<Harness content={DOC} viewMode={mode} />)
      expect(screen.queryByTestId(TEST_IDS.COMMENT_TOOL_MODE)).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.COMMENT_TOOL_LIST)).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.COMMENT_HOST_OVERLAY)).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.COMMENT_HOST_ICON)).toBeNull()
    }
    expect(set).not.toHaveBeenCalled()
    expect(api.list).not.toHaveBeenCalled()
  })

  it('OD-02 no comment surface hands comments to an agent: no Ask agent item, button or string in the window, the drawer or the comment words of either preview', async () => {
    const user = userEvent.setup()
    render(<Harness content={DOC} />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    const strings = JSON.stringify([COPY_MODULE, WORDS_MODULE])
    expect(strings).not.toMatch(/ask (the |an )?agent|send to (the )?(agent|terminal)/i)
    await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
    await user.click(await screen.findByTestId(TEST_IDS.COMMENT_DRAWER_ROW_OPEN))
    const surfaces = [screen.getByTestId(TEST_IDS.COMMENT_DRAWER), await screen.findByTestId('comment-window')]
    for (const surface of surfaces) {
      expect(within(surface).queryAllByRole('button').map(b => b.textContent ?? '').join('|')).not.toMatch(/agent/i)
    }
  })

  it('OD-08 the comment view is this file only: the list asks for the open file, and the drawer shows its comments and no other file', async () => {
    const user = userEvent.setup()
    render(<Harness content={DOC} />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    for (const [request] of api.list.mock.calls as Array<[{ filePath: string }]>) expect(request.filePath).toBe(FILE_PATH)
    await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
    const drawer = await screen.findByTestId(TEST_IDS.COMMENT_DRAWER)
    expect(within(drawer).getAllByTestId(TEST_IDS.COMMENT_DRAWER_ROW_OPEN)).toHaveLength(1)
    expect(drawer.textContent).not.toMatch(/project|all files/i)
  })
})
