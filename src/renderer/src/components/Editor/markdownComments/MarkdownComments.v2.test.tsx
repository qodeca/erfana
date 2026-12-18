// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Markdown Preview comments after comments-v2 (spec 024 commit 14): the
 * Markdown halves of C-07, C-10, C-11, C-12, C-16, C-17 and C-22, and the
 * host's wiring of C-15, C-20 and OD-06 – the real preview, host, drawer and
 * window, with only the bridge mocked.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadPlacement } from '../../../../../shared/ipc/file-comment-schema'
import { editorSaveRegistry } from '../../../services/editorSaveRegistry'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TEST_IDS } from '../../../constants/testids'
import { COMMENT_LIST_COPY, MARKDOWN_COPY, MD_SPOKEN_COPY, MD_SURFACE_COPY, SELECTION_COPY } from '../../Comments/commentCopyWords'
import { ANNOUNCE_ON } from '../../../../../shared/selectMode/selectModeCopy'
import { COMMENT_ACTIVE_HIGHLIGHT, COMMENT_HIGHLIGHT } from '../../Comments/overlay/commentHighlights'
import { SELECTION_BUTTON_DELAY_MS } from '../../../../../shared/comments/overlayCore/selectionRules'
import {
  FILE_PATH,
  Harness,
  PANEL_ID,
  addCommentOn,
  fileView,
  findCommentDialog,
  installApi,
  layOutForBubble,
  openSelectMenu,
  resetStores,
  selectMenuOn,
  setSettings,
  thread,
  type FileCommentsMock
} from './__test-utils__/harness'
import { MARKDOWN_SELECT_WORDS } from '../../Comments/selectModeWords'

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
  'Second paragraph here.',
  ''
].join('\n')

const WORDS: ThreadPlacement = { threadKey: 'w1', line: 6, tag: 'p', sel: { exact: 'ten customers', prefix: 'beta to ', suffix: ' by' } }
const ON_ITEM: ThreadPlacement = { threadKey: 't1', line: 9, tag: 'li' }

const content = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture) .markdown-preview-content')!
const paragraph = (): HTMLElement => content().querySelector<HTMLElement>('p[data-line-start="6"]')!
const listItem = (line: number): HTMLElement => content().querySelector<HTMLElement>(`li[data-line-start="${line}"]`)!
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

/** Select the first occurrence of `words` in `el`. */
function selectWords(el: HTMLElement, words: string): void {
  const at = el.textContent!.indexOf(words)
  const range = document.createRange()
  range.setStart(...point(el, at))
  range.setEnd(...point(el, at + words.length))
  const selection = window.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Chromium's caret-from-point, answering `offset` characters into `el` for any point. */
function caretAt(el: HTMLElement, offset: number): void {
  Object.defineProperty(document, 'caretRangeFromPoint', {
    configurable: true,
    value: () => {
      const range = document.createRange()
      range.setStart(...point(el, offset))
      return range
    }
  })
}

/** A plain left click at one point: no drag, no selection. */
function plainClick(el: HTMLElement): void {
  fireEvent.mouseDown(el, { button: 0, clientX: 20, clientY: 20 })
  fireEvent.click(el, { button: 0, clientX: 20, clientY: 20 })
}

describe('Markdown Preview comments – comments-v2', () => {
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
    api = installApi(fileView([thread('t1', 9, 'li'), thread('w1', 6, 'p')]), [ON_ITEM, WORDS])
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
    delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint
    portalRoot.remove()
    unregister()
    useProjectStore.setState({ dockviewApi: null, dirtyPanelIds: new Set() })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function ready(): Promise<void> {
    render(<Harness content={DOC} />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)).toHaveAccessibleName('2 comments'))
  }

  describe('C-22 #509 D17 (Markdown) in Select mode a target, commented or not, opens the Select menu', () => {
    it('C-22 (Markdown) a commented list item selected in Select mode opens the Select menu from its bubble – not its threads, not a blank new comment', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      layOutForBubble(listItem(9))
      await user.click(listItem(9))
      // The click only selects (owner decisions 2026-12-16): nothing opens until the bubble is clicked.
      expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
      expect(screen.queryByTestId(TEST_IDS.COMMENT_WINDOW)).toBeNull()
      const menu = await openSelectMenu(user)
      expect(menu).toHaveAccessibleName('List item, line 9')
      expect(within(menu).getByTestId(TEST_IDS.COMMENT_MENU_ADD)).toBeVisible()
      expect(screen.queryByTestId(TEST_IDS.COMMENT_WINDOW)).toBeNull()
      expect(api.openDraft).not.toHaveBeenCalled()
    })

    it('C-22 (Markdown) Add comment in the menu is always a new thread, on a target with or without one', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      await addCommentOn(user, listItem(8))
      expect(await findCommentDialog('new', 'List item')).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      await selectMenuOn(user, listItem(9))
      await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD))
      expect(await findCommentDialog('new', 'List item')).toBeVisible()
    })

    it('C-22 (Markdown) a commented target the keys moved the selection to: Enter opens the Select menu, not the thread', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      act(() => listItem(9).focus())
      // The picker moves from the focused block: Shift+Tab then Tab lands on the item again.
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      await waitFor(() => expect(content().querySelector('h1')).toHaveFocus())
      // The first Tab selects the heading; the next keys move the selection (owner decision 2026-12-17).
      await user.keyboard('{Tab}{Tab}{Tab}{Alt>}{ArrowDown}{/Alt}{Tab}')
      expect(listItem(9)).toHaveFocus()
      // Nothing opened on the way; the item is the selected one, so Enter opens its menu.
      expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
      await user.keyboard('{Enter}')
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      expect(menu).toHaveAccessibleName('List item, line 9')
      expect(screen.queryByTestId(TEST_IDS.COMMENT_WINDOW)).toBeNull()
    })
  })

  describe('C-17 (Markdown) clicking a mark', () => {
    it('C-17 (Markdown) a plain click on commented words opens that thread, outside comment mode', async () => {
      await ready()
      caretAt(paragraph(), paragraph().textContent!.indexOf('customers'))
      plainClick(paragraph())
      expect(await findCommentDialog('threads', 'Paragraph')).toBeVisible()
      expect(api.openDraft).not.toHaveBeenCalled()
    })

    it('C-17 (Markdown) Esc on the preview closes a window opened outside comment mode, and its release never reaches the preview (#445)', async () => {
      const user = userEvent.setup()
      await ready()
      caretAt(paragraph(), paragraph().textContent!.indexOf('customers'))
      plainClick(paragraph())
      const dialog = await findCommentDialog('threads', 'Paragraph')
      expect(dialog).toBeVisible()
      // The dialog places its initial focus on a timer (BaseDialog's focus delay). Let it land first: under load it
      // could otherwise fire between the focus below and the Esc press, and the press would be the dialog's, not the
      // preview's – a different case (#530 slice 7) whose release goes to <body> (#530 flake).
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
      const leaked: string[] = []
      const pressedOn: EventTarget[] = []
      const onKeyUp = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') leaked.push(event.type)
      }
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && event.target !== null) pressedOn.push(event.target)
      }
      document.addEventListener('keyup', onKeyUp)
      window.addEventListener('keydown', onKeyDown, true)
      try {
        // A mark is not a tab stop outside the mode: Esc on the preview is Esc on its scroller (C-08.1)
        const scroller = paragraph().closest<HTMLElement>('[tabindex]')!
        act(() => scroller.focus())
        await user.keyboard('{Escape}')
        // The press was the preview's: nothing moved focus off the scroller before it.
        expect(pressedOn).toEqual([scroller])
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Comment thread' })).toBeNull())
        expect(leaked).toEqual([])
        expect(modeTool()).toHaveAttribute('aria-pressed', 'false')
      } finally {
        document.removeEventListener('keyup', onKeyUp)
        window.removeEventListener('keydown', onKeyDown, true)
      }
    })

    it('C-17 M33 (Markdown) in Select mode a click on the words selects them, and their bubble opens the Select menu with Open thread first, which opens that thread only', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      layOutForBubble(paragraph())
      caretAt(paragraph(), paragraph().textContent!.indexOf('ten'))
      plainClick(paragraph())
      expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
      const menu = await openSelectMenu(user)
      const items = within(menu).getAllByRole('menuitem')
      expect(items[0]).toHaveTextContent(MARKDOWN_SELECT_WORDS.openThread)
      expect(items[0]).toHaveAttribute('data-testid', TEST_IDS.COMMENT_MENU_OPEN_THREAD)
      expect(items[1]).toHaveTextContent(MD_SURFACE_COPY.addComment)
      // Never the thread directly.
      expect(screen.queryByTestId(TEST_IDS.COMMENT_WINDOW)).toBeNull()
      await user.click(items[0])
      expect(await findCommentDialog('threads', 'Paragraph')).toBeVisible()
      expect(api.openDraft).not.toHaveBeenCalled()
    })

    describe('S-03 (Markdown) a Changed comment opened from its words', () => {
      const changed = { state: 'changed' as const, was: 'ten customers', now: 'nine customers' }

      beforeEach(() => {
        api.list.mockResolvedValue({ ok: true, file: fileView([thread('t1', 9, 'li'), thread('w1', 6, 'p', { change: changed })]), placements: [ON_ITEM, WORDS] })
      })

      async function readyChanged(): Promise<void> {
        render(<Harness content={DOC} />)
        await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)).toHaveAccessibleName(/^2 comments/))
      }

      it('S-03 (Markdown) outside comment mode it opens on the title, never on Resolve', async () => {
        await readyChanged()
        caretAt(paragraph(), paragraph().textContent!.indexOf('customers'))
        plainClick(paragraph())
        const dialog = await findCommentDialog('threads', 'Paragraph')
        await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
        expect(screen.getByTestId(TEST_IDS.COMMENT_WINDOW_TITLE)).toHaveFocus()
      })

      it('S-03 (Markdown) in Select mode, from Open thread, Resolve and next leads, as the state table says', async () => {
        const user = userEvent.setup()
        await readyChanged()
        await user.click(modeTool())
        layOutForBubble(paragraph())
        caretAt(paragraph(), paragraph().textContent!.indexOf('customers'))
        plainClick(paragraph())
        await openSelectMenu(user)
        await user.click(await screen.findByTestId(TEST_IDS.COMMENT_MENU_OPEN_THREAD))
        await findCommentDialog('threads', 'Paragraph')
        await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_RESOLVE_NEXT)).toHaveFocus())
      })
    })

    it('C-17 (Markdown) a click beside the words, or a drag over them, opens nothing', async () => {
      await ready()
      caretAt(paragraph(), 2)
      plainClick(paragraph())
      caretAt(paragraph(), paragraph().textContent!.indexOf('customers'))
      fireEvent.mouseDown(paragraph(), { button: 0, clientX: 0, clientY: 20 })
      fireEvent.click(paragraph(), { button: 0, clientX: 80, clientY: 20 })
      await act(async () => {})
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it("C-17 (Markdown) the open thread's words wear the active mark; hovering an icon raises its words", async () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))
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
      const user = userEvent.setup()
      await ready()
      const paintedAs = (name: string): string[] =>
        ((set.mock.calls.filter(([painted]) => painted === name).at(-1)?.[1] as FakeHighlight | undefined)?.ranges ?? []).map(r => r.toString())
      await waitFor(() => expect(paintedAs(COMMENT_HIGHLIGHT)).toEqual(['ten customers']))
      const icons = screen.getAllByTestId(TEST_IDS.COMMENT_HOST_ICON)
      const wordsIcon = icons.find(icon => icon.getAttribute('aria-label')?.includes('paragraph'))!
      fireEvent.mouseEnter(wordsIcon)
      await waitFor(() => expect(paintedAs(COMMENT_ACTIVE_HIGHLIGHT)).toEqual(['ten customers']))
      fireEvent.mouseLeave(wordsIcon)
      await user.click(wordsIcon)
      await findCommentDialog('threads', 'Paragraph')
      await waitFor(() => expect(paintedAs(COMMENT_ACTIVE_HIGHLIGHT)).toEqual(['ten customers']))
    })
  })

  describe('C-10 (Markdown) the spoken target', () => {
    it('C-10 (Markdown) keyboard entry says the mode and the first target in one sentence, then kind, line, words and comments', async () => {
      const user = userEvent.setup()
      await ready()
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      // QG-8 UX-03: one sentence – the shared "on" words, then the first target; no second sentence in the same frame.
      await waitFor(() => expect(polite().textContent).toBe(MARKDOWN_SELECT_WORDS.onAt(MD_SPOKEN_COPY.target('H1 heading', 4, 'Plan', 0))))
      expect(polite().textContent?.startsWith(MARKDOWN_SELECT_WORDS.modeOn)).toBe(true)
      // The first key selects the outlined heading and says it again (owner decision 2026-12-17); the next moves.
      await user.keyboard('{Tab}')
      await waitFor(() => expect(polite()).toHaveTextContent(MD_SPOKEN_COPY.target('H1 heading', 4, 'Plan', 0) + MARKDOWN_SELECT_WORDS.stepHint))
      await user.keyboard('{Tab}')
      await waitFor(() =>
        expect(polite()).toHaveTextContent(
          MD_SPOKEN_COPY.target('paragraph', 6, 'We ship the beta to ten customers by Friday.', 1) + MARKDOWN_SELECT_WORDS.stepHint
        )
      )
      // The list, into it, then its second item: past the third step the keys are no longer added.
      await user.keyboard('{Tab}{Alt>}{ArrowDown}{/Alt}{Tab}')
      expect(listItem(9)).toHaveFocus()
      await waitFor(() => expect(polite().textContent).toBe(MD_SPOKEN_COPY.target('list item', 9, 'two', 1)))
      expect(polite().textContent).toBe('List item, line 9: “two”. 1 comment.')
    })

    it('C-10 (Markdown) Tab past either end of a level says so, with the one template and its kind word', async () => {
      const user = userEvent.setup()
      await ready()
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      await waitFor(() => expect(content().querySelector('h1')).toHaveFocus())
      // The first key selects the outlined heading (owner decision 2026-12-17).
      await user.keyboard('{Shift>}{Tab}{/Shift}')
      await user.keyboard('{Shift>}{Tab}{/Shift}')
      await waitFor(() => expect(polite()).toHaveTextContent('First H1 heading at this level.'))
      for (let i = 0; i < 3; i += 1) await user.keyboard('{Tab}')
      await waitFor(() => expect(polite()).toHaveTextContent('Paragraph, line 11: “Second paragraph here.”.'))
      await user.keyboard('{Tab}')
      await waitFor(() => expect(polite()).toHaveTextContent('Last paragraph at this level – Up for the parent.'))
    })
  })

  describe('C-11 (Markdown) icons are real buttons', () => {
    it('C-11 (Markdown) an icon is a named button outside the Tab order, pressed with Enter or Space', async () => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))
      const user = userEvent.setup()
      await ready()
      const icon = screen.getAllByTestId(TEST_IDS.COMMENT_HOST_ICON).find(el => el.getAttribute('aria-label')?.includes('list item'))!
      expect(icon.tagName).toBe('BUTTON')
      expect(icon).toHaveAttribute('type', 'button')
      expect(icon).toHaveAttribute('tabindex', '-1')
      expect(icon).toHaveAccessibleName('1 comment on list item, line 9. Open.')
      act(() => icon.focus())
      await user.keyboard('{Enter}')
      expect(await findCommentDialog('threads', 'List item')).toBeVisible()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      act(() => icon.focus())
      await user.keyboard(' ')
      expect(await findCommentDialog('threads', 'List item')).toBeVisible()
    })
  })

  describe('C-12 (Markdown) one comment mark', () => {
    const css = readFileSync(resolve(__dirname, '../../Comments/overlay/CommentOverlayLayer.css'), 'utf8')
    const tokens = readFileSync(resolve(__dirname, '../../../styles/design-tokens.css'), 'utf8')
    /** The last rule for `selector` outside the forced-colours block: the one that decides its look. */
    const rule = (selector: string): string => {
      const at = css.slice(0, css.indexOf('@media (forced-colors: active)')).lastIndexOf(`${selector} {`)
      return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
    }

    it('C-12 (Markdown) the mark is the shared fill and bar, never the selection colour and never the link colour', () => {
      const mark = css.slice(css.indexOf('::highlight(erf-comment),'), css.indexOf('}', css.indexOf('::highlight(erf-comment),')))
      expect(mark).toContain('var(--color-comment-mark)')
      expect(mark).toContain('var(--comment-mark-bar-width) var(--color-comment-mark-bar)')
      expect(mark).toContain('text-decoration-skip-ink: none')
      expect(mark).not.toMatch(/--color-bg-selected|--color-link/)
      expect(tokens).toMatch(/--color-comment-mark: color-mix\(in srgb, var\(--color-accent-primary\) 35%, transparent\)/)
    })

    it('C-12 (Markdown) the selection keeps its own look, and the open thread doubles the bar instead of a stronger fill', () => {
      expect(rule('.markdown-preview-content ::selection')).toContain('var(--color-bg-selected)')
      const active = rule('::highlight(erf-comment-active)')
      expect(active).toContain('text-decoration-style: double')
      expect(active).not.toContain('background-color')
    })

    it('C-12 (Markdown) forced colours: the mark is Mark and MarkText with a CanvasText bar, Highlight stays the selection', () => {
      const forced = css.slice(css.indexOf('@media (forced-colors: active)'))
      expect(forced).toMatch(/::highlight\(erf-comment\),\s*::highlight\(erf-comment-active\) \{\s*background-color: Mark;\s*color: MarkText;\s*text-decoration-color: CanvasText;/)
      expect(forced).toMatch(/::selection \{\s*background-color: Highlight;/)
    })
  })

  describe('C-16 (Markdown) selection and the toggle', () => {
    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
      vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(100, 200, 80, 20)] as unknown as DOMRectList)
    })

    it('C-16 #530 (Markdown) turning the mode on with words selected only turns it on – no Comment chip – and says so', async () => {
      await ready()
      selectWords(paragraph(), 'beta')
      fireEvent.click(modeTool())
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
      expect(screen.queryByRole('dialog')).toBeNull()
      await waitFor(() => expect(polite()).toHaveTextContent(MD_SPOKEN_COPY.modeOnSelected))
      expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()
    })

    it('C-16 (Markdown) from the keyboard, Enter opens the Select menu about the selected words, and Add comment takes them', async () => {
      await ready()
      selectWords(paragraph(), 'beta')
      // Raw key events: user-event moves the document selection with focus, which a browser does not do
      // for a block that is not editable.
      fireEvent.keyDown(document.body, { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true })
      await waitFor(() => expect(paragraph()).toHaveFocus())
      await waitFor(() => expect(polite()).toHaveTextContent(MD_SPOKEN_COPY.modeOnSelected))
      // jsdom drops the selection when a block takes focus; a browser keeps it. Put it back as a browser has it.
      selectWords(paragraph(), 'beta')
      fireEvent.keyDown(paragraph(), { key: 'Enter' })
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      expect(menu).toHaveAccessibleName(SELECTION_COPY.menuLabel)
      fireEvent.click(within(menu).getByTestId(TEST_IDS.COMMENT_MENU_ADD))
      expect(await findCommentDialog('new', 'Paragraph')).toBeVisible()
      expect(screen.getByTestId(TEST_IDS.COMMENT_WORDS)).toHaveTextContent('beta')
    })

    it('#530 (Markdown) no Comment chip after a drag, the basic menu outside Select mode (A6), and Select-mode copy', async () => {
      const user = userEvent.setup()
      await ready()
      selectWords(paragraph(), 'beta')
      fireEvent.mouseUp(paragraph(), { button: 0 })
      await act(() => new Promise(resolve => setTimeout(resolve, SELECTION_BUTTON_DELAY_MS * 3)))
      expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()
      fireEvent.contextMenu(paragraph(), { clientX: 110, clientY: 205 })
      const menu = await screen.findByRole('menu', { name: 'Preview actions' })
      const items = within(menu).getAllByRole('menuitem').map(el => el.querySelector('.context-menu-label')?.textContent ?? el.textContent)
      expect(items).toEqual(['Copy', 'Select all'])
      expect(within(menu).getByRole('menuitem', { name: 'Copy' })).not.toHaveAttribute('aria-disabled')
      await user.keyboard('{Escape}')
      window.getSelection()?.removeAllRanges()
      fireEvent.click(modeTool(), { detail: 1 })
      await waitFor(() => expect(polite()).toHaveTextContent(MARKDOWN_COPY.modeOn))
      // #507 D6: the tooltip names Select mode and both chords; the on-sentence teaches click, right-click and Enter.
      expect(MARKDOWN_COPY.modeOn).toBe(ANNOUNCE_ON)
      expect(modeTool().dataset.tip).toBe('Select mode (Ctrl+E or Ctrl+Alt+M)')
      // The empty drawer teaches both gestures too.
      api.list.mockResolvedValue({ ok: true, file: fileView([]), placements: [] })
      await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
      expect(await screen.findByText(MARKDOWN_COPY.drawerNone)).toBeVisible()
    })
  })

  describe('C-07 (Markdown) Comment on specific words by keyboard', () => {
    it('C-07 (Markdown) the keyboard route is complete: pick, Enter, Comment on specific words, select, Save with the words', async () => {
      const user = userEvent.setup()
      api = installApi(fileView([]), [])
      render(<Harness content={DOC} />)
      await waitFor(() => expect(api.list).toHaveBeenCalled())
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      await waitFor(() => expect(content().querySelector('h1')).toHaveFocus())
      // The first Tab selects the heading, the next moves the selection to the paragraph (owner decision 2026-12-17);
      // Enter on the selected one opens the Select menu; its Add comment, by keys, the window.
      await user.keyboard('{Tab}{Tab}{Enter}')
      const add = await screen.findByTestId(TEST_IDS.COMMENT_MENU_ADD)
      act(() => add.focus())
      await user.keyboard('{Enter}')
      await findCommentDialog('new', 'Paragraph')
      // The dialog's first focus lands on a short timer: let it land before moving on by keys.
      await waitFor(() => expect(screen.getByTestId('comment-new-field')).toHaveFocus())
      const toggle = screen.getByTestId(TEST_IDS.COMMENT_NARROW_TOGGLE)
      act(() => toggle.focus())
      await user.keyboard('{Enter}')
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      const field = screen.getByRole('textbox', { name: SELECTION_COPY.narrowLabel('paragraph', 6) })
      act(() => {
        ;(field as HTMLTextAreaElement).focus()
        ;(field as HTMLTextAreaElement).setSelectionRange(20, 33)
        fireEvent.select(field)
      })
      expect(screen.getByTestId(TEST_IDS.COMMENT_NARROW_RESULT)).toHaveTextContent(SELECTION_COPY.result('ten customers'))
      await user.type(screen.getByTestId('comment-new-field'), 'Which ten?')
      act(() => screen.getByTestId('comment-save').focus())
      await user.keyboard('{Enter}')
      await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1))
      expect(api.save.mock.calls[0][0]).toMatchObject({ sel: { exact: 'ten customers' } })
    })
  })

  describe('C-15 / C-20 the Markdown toolbar and OD-06 in the host', () => {
    it('C-20 (Markdown) the toolbar has Comment mode and the count only, icons and a number; the drawer has the icons checkbox', async () => {
      const user = userEvent.setup()
      await ready()
      const toolbar = screen.getByTestId('harness-toolbar')
      expect(within(toolbar).getAllByRole('button')).toHaveLength(2)
      expect(screen.queryByTestId(TEST_IDS.COMMENT_TOOL_ICONS)).toBeNull()
      const count = screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)
      expect(count).toHaveTextContent(/^2$/)
      expect(count).toHaveAccessibleName('2 comments')
      await user.click(count)
      expect(count).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('checkbox', { name: COMMENT_LIST_COPY.showIcons })).toBeChecked()
    })

    it('C-15 (Markdown) a damaged comment is the ▲ counter on the count and a Can\'t edit row', async () => {
      const user = userEvent.setup()
      api.list.mockResolvedValue({
        ok: true,
        file: fileView([thread('t1', 9, 'li')], {
          damaged: [{ blockKey: 'b1', rawHash: 'b'.repeat(64), reason: 'bad-json', line: 30, raw: '<!-- erfana:comment x -->' }]
        }),
        placements: [ON_ITEM]
      })
      render(<Harness content={DOC} />)
      const count = screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST)
      await waitFor(() => expect(count).toHaveAccessibleName('1 comment, 1 damaged'))
      expect(count.querySelector('.erf-counter--attention')).toHaveTextContent('1')
      await user.click(count)
      expect(await screen.findByTestId(TEST_IDS.COMMENT_FILTER_CANT_EDIT)).toHaveTextContent("Problems 1")
    })

    it('OD-06 (Markdown) open comments removed outside Erfana are noted in the drawer, session only', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(screen.getByTestId(TEST_IDS.COMMENT_TOOL_LIST))
      expect(screen.queryByTestId(TEST_IDS.COMMENT_DRAWER_REMOVED)).toBeNull()
      api.list.mockResolvedValue({ ok: true, file: fileView([thread('w1', 6, 'p')]), placements: [WORDS] })
      act(() => api.emitChanged())
      const note = await screen.findByTestId(TEST_IDS.COMMENT_DRAWER_REMOVED)
      expect(note).toHaveTextContent('1 open comment was removed from notes.md outside Erfana.')
      await user.click(screen.getByTestId(TEST_IDS.COMMENT_DRAWER_REMOVED_SHOW))
      expect(screen.getByRole('list', { name: COMMENT_LIST_COPY.removedList })).toHaveTextContent('Comment t1')
      await user.click(screen.getByTestId(TEST_IDS.COMMENT_DRAWER_REMOVED_DISMISS))
      expect(screen.queryByTestId(TEST_IDS.COMMENT_DRAWER_REMOVED)).toBeNull()
    })
  })
})
