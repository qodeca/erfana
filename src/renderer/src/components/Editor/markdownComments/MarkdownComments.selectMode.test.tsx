// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown Preview's Select mode (#507, #509; plan S8b): the shortcuts
 * (D16, M29), the mode's end when the panel goes inactive (D23), the menu
 * from the keyboard (D17), the label that follows focus (D20) and focus
 * coming back to the content after a prompt dialog (QG-4a F9) – the real
 * preview, host, menu and dialog, with only the bridge mocked.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry } from '../../../services/editorSaveRegistry'
import { usePreviewCommentStore } from '../../../stores/usePreviewCommentStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TEST_IDS } from '../../../constants/testids'
import { ANNOUNCE_OFF, ANNOUNCE_ON } from '../../../../../shared/selectMode/selectModeCopy'
import { MD_SPOKEN_COPY } from '../../Comments/commentCopyWords'
import type { ViewMode } from '../MarkdownEditorPanel/types'
import { FILE_PATH, Harness, PANEL_ID, fileView, installApi, layOutForBubble, resetStores, selectMenuOn, setSettings, type FileCommentsMock } from './__test-utils__/harness'
import { MARKDOWN_SELECT_WORDS } from '../../Comments/selectModeWords'

const DOC = ['# Plan', '', 'First paragraph.', '', '- one', '- two', ''].join('\n')

const content = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture) .markdown-preview-content')!
const scroller = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture)')!
const paragraph = (): HTMLElement => content().querySelector<HTMLElement>('p[data-line-start="3"]')!
const modeTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
const modeTab = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_HOST_MODE_TAB)
const polite = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_ANNOUNCE)
const storedMode = (): boolean => usePreviewCommentStore.getState().panels.get(PANEL_ID)?.mode === true

describe('Markdown Preview – Select mode (#507, #509)', () => {
  let api: FileCommentsMock
  let portalRoot: HTMLDivElement
  let unregister: () => void

  beforeEach(() => {
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    Element.prototype.scrollIntoView ??= vi.fn()
    resetStores()
    api = installApi(fileView([]), [])
    setSettings()
    const panel = { id: PANEL_ID, params: { filePath: FILE_PATH }, view: { contentComponent: 'editor' }, api: { setActive: vi.fn() } }
    unregister = editorSaveRegistry.register(PANEL_ID, { save: vi.fn(async () => true), hasConflict: () => false, holdAutosave: vi.fn(() => () => {}) })
    useProjectStore.setState({
      dockviewApi: { panels: [panel], getPanel: (id: string) => (id === PANEL_ID ? panel : undefined) } as unknown as DockviewApi,
      dirtyPanelIds: new Set()
    })
  })
  afterEach(() => {
    portalRoot.remove()
    unregister()
    useProjectStore.setState({ dockviewApi: null, dirtyPanelIds: new Set() })
    vi.restoreAllMocks()
  })

  function renderPanel(viewMode: ViewMode = 'preview', isActivePanel = true) {
    const view = render(<Harness content={DOC} viewMode={viewMode} isActivePanel={isActivePanel} />)
    return {
      ...view,
      show: (next: ViewMode, active = true) => view.rerender(<Harness content={DOC} viewMode={next} isActivePanel={active} />)
    }
  }

  async function ready(): Promise<ReturnType<typeof renderPanel>> {
    const panel = renderPanel()
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    return panel
  }

  describe('D16 the shortcuts', () => {
    it('Cmd/Ctrl+E turns Select mode on and says so; a second press opens the Select menu for the hovered block', async () => {
      const user = userEvent.setup()
      await ready()
      await user.keyboard('{Control>}e{/Control}')
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
      // From the keyboard the mode and the first block are said in one sentence (C-10).
      await waitFor(() => expect(polite().textContent).toBe(MARKDOWN_SELECT_WORDS.onAt(MD_SPOKEN_COPY.target('H1 heading', 1, 'Plan', 0))))
      // QG-8 UX-03: the turn-on words are in that one sentence, not said separately and lost.
      expect(polite().textContent).toContain(ANNOUNCE_ON)
      fireEvent.mouseMove(paragraph())
      expect(modeTab()).toHaveTextContent('Select mode · Paragraph, line 3 · Esc to leave')
      await user.keyboard('{Control>}e{/Control}')
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      // #530: no header line – the target the header named is the menu's accessible name.
      expect(menu).toHaveAccessibleName('Paragraph, line 3')
      expect(menu).not.toHaveAttribute('aria-describedby')
      expect(within(menu).getAllByRole('menuitem')[0]).toHaveTextContent('Add comment')
      // Still on: the second press is the menu's, not the toggle's.
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    })

    it('F9: from a second Cmd/Ctrl+E on the hovered block, Ask… then Cancel puts focus back on that block', async () => {
      const user = userEvent.setup()
      await ready()
      await user.keyboard('{Control>}e{/Control}')
      // The keyboard turn-on outlines the first block; let it land first, or it can take the outline back from the hover.
      await waitFor(() => expect(polite().textContent).toBe(MARKDOWN_SELECT_WORDS.onAt(MD_SPOKEN_COPY.target('H1 heading', 1, 'Plan', 0))))
      fireEvent.mouseMove(paragraph())
      expect(modeTab()).toHaveTextContent('Select mode · Paragraph, line 3 · Esc to leave')
      await user.keyboard('{Control>}e{/Control}')
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      expect(menu).toHaveAccessibleName('Paragraph, line 3')
      await user.click(within(menu).getByRole('menuitem', { name: 'Ask' }))
      const dialog = await screen.findByRole('dialog')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(paragraph()).toHaveFocus())
      expect(modeTab()).toHaveTextContent('Select mode · Paragraph, line 3 · Esc to leave')
    })

    it('the second Cmd/Ctrl+E with nothing outlined opens the menu for the first block in view', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      await user.keyboard('{Control>}e{/Control}')
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      expect(menu).toHaveAccessibleName('H1 heading, line 1')
    })

    it('Cmd/Ctrl+Alt+M still toggles, for one more release', async () => {
      const user = userEvent.setup()
      await ready()
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
      await user.keyboard('{Control>}{Alt>}m{/Alt}{/Control}')
      expect(modeTool()).toHaveAttribute('aria-pressed', 'false')
      await waitFor(() => expect(polite()).toHaveTextContent(ANNOUNCE_OFF))
    })

    it('M29: Cmd/Ctrl+E while typing in the editor in a split view does nothing; with focus in the preview pane it toggles', async () => {
      const user = userEvent.setup()
      const panel = renderPanel('split')
      // The editor's text field, standing in for Monaco.
      const editor = document.createElement('textarea')
      document.body.appendChild(editor)
      act(() => editor.focus())
      await user.keyboard('{Control>}e{/Control}')
      expect(storedMode()).toBe(false)
      editor.remove()

      panel.show('preview')
      await waitFor(() => expect(api.list).toHaveBeenCalled())
      expect(modeTool()).toHaveAttribute('aria-pressed', 'false')
      act(() => scroller().focus())
      await user.keyboard('{Control>}e{/Control}')
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
    })

    it('a modal dialog keeps Cmd/Ctrl+E: typing it in the prompt dialog leaves the mode on', async () => {
      const user = userEvent.setup()
      await ready()
      await user.click(modeTool())
      await selectMenuOn(user, paragraph())
      await user.click(await screen.findByRole('menuitem', { name: 'Ask' }))
      const dialog = await screen.findByRole('dialog')
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
      await user.keyboard('{Control>}e{/Control}')
      expect(modeTool()).toHaveAttribute('aria-pressed', 'true')
      expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
    })
  })

  it('D23: switching to another tab or panel ends Select mode; it stays off when the panel is active again', async () => {
    const user = userEvent.setup()
    const panel = await ready()
    await user.click(modeTool())
    expect(storedMode()).toBe(true)
    panel.show('preview', false)
    await waitFor(() => expect(storedMode()).toBe(false))
    panel.show('preview', true)
    expect(modeTool()).toHaveAttribute('aria-pressed', 'false')
  })

  it('a mouse click on the toggle says the on-sentence', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    await waitFor(() => expect(polite()).toHaveTextContent(ANNOUNCE_ON))
  })

  it('a panel that was never active keeps its mode: only leaving the active panel ends it', async () => {
    usePreviewCommentStore.getState().patch(PANEL_ID, { mode: true })
    renderPanel('preview', false)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    expect(storedMode()).toBe(true)
  })

  it('Enter selects the outlined block and Enter again opens the Select menu; Shift+F10 and the Menu key open it at once', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    // jsdom lays nothing out: the "…" bubble of what is selected shows only for a block with a box.
    layOutForBubble(paragraph())
    // Owner decisions 2026-12-16: the first Enter only selects; Esc closes the menu, then clears the selection.
    for (const keys of [['{Enter}', '{Enter}'], ['{Shift>}{F10}{/Shift}'], ['{ContextMenu}']]) {
      const label = keys.join(' ')
      act(() => scroller().focus())
      fireEvent.mouseMove(paragraph())
      for (const key of keys.slice(0, -1)) {
        await user.keyboard(key)
        expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW), label).toBeNull()
        await waitFor(() => expect(screen.getByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE)).toBeInTheDocument())
      }
      await user.keyboard(keys.at(-1)!)
      const menu = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
      expect(menu, label).toHaveAccessibleName('Paragraph, line 3')
      expect(screen.queryByTestId(TEST_IDS.COMMENT_WINDOW)).toBeNull()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull())
      expect(screen.getByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE)).toBeInTheDocument()
      act(() => scroller().focus())
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE)).toBeNull())
      expect(modeTool(), label).toHaveAttribute('aria-pressed', 'true')
    }
  })

  it('D20, F9, QG M7: the label follows focus into the menu and is gone while the dialog is open; Ask… then Cancel puts focus back on the block, still outlined', async () => {
    const user = userEvent.setup()
    await ready()
    await user.click(modeTool())
    await selectMenuOn(user, paragraph())
    expect(modeTab()).toHaveTextContent('Esc closes the menu')

    await user.click(screen.getByRole('menuitem', { name: 'Ask' }))
    const dialog = await screen.findByRole('dialog')
    // QG M7: a dialog shows no Select mode label – the frame stays.
    await waitFor(() => expect(screen.queryByTestId(TEST_IDS.COMMENT_HOST_MODE_TAB)).toBeNull())
    expect(screen.getByTestId(TEST_IDS.COMMENT_HOST_OVERLAY)).toHaveClass('erf-comment-host--mode')

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(paragraph()).toHaveFocus())
    expect(screen.getByTestId(TEST_IDS.COMMENT_HOST_OUTLINE)).toBeInTheDocument()
    expect(modeTab()).toHaveTextContent('Select mode · Paragraph, line 3 · Esc to leave')
    expect(api.openDraft).not.toHaveBeenCalled()
  })

  describe('K-8 Esc in the preview leaves Select mode for the toggle', () => {
    // Reloads from disk: an edit below the list, then a save's new block above it, which moves the list down.
    const EDITED = `${DOC}\nClosing paragraph.\n`
    const SAVED = EDITED.replace('- one', '<!-- erfana:comment v1\nid: x\n-->\n\n- one')
    const itemOne = (): HTMLElement => [...content().querySelectorAll<HTMLElement>('li')].find(li => li.textContent === 'one')!

    it('even when a reload runs its effects between the scroller listeners that hear the Esc', async () => {
      const user = userEvent.setup()
      const view = render(<Harness content={DOC} />)
      await waitFor(() => expect(api.list).toHaveBeenCalled())
      await user.keyboard('{Control>}e{/Control}')
      await waitFor(() => expect(content().querySelector('h1')).toHaveFocus())
      // The first Tab selects the heading; the rest move the selection to the item (owner decision 2026-12-17).
      await user.keyboard('{Tab}{Tab}{Tab}{Alt>}{ArrowDown}{/Alt}')
      expect(itemOne()).toHaveFocus()
      // Esc takes that selection away first; the Esc this case is about is the one that leaves the mode.
      await user.keyboard('{Escape}')
      expect(storedMode()).toBe(true)
      expect(itemOne()).toHaveFocus()

      // A scroller listener ahead of the picker's – the selection button's own Esc (`useSelectionComments`) – is
      // where Chromium runs React's pending work for a real key, between two listeners of one dispatch (CI run
      // 49381905518). Here that work is the save's reload; the reload before it puts this listener ahead.
      let reloadOnKey = false
      scroller().addEventListener('keydown', () => {
        if (reloadOnKey) view.rerender(<Harness content={SAVED} />)
      })
      view.rerender(<Harness content={EDITED} />)
      expect(itemOne()).toHaveFocus()

      reloadOnKey = true
      itemOne().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))

      await waitFor(() => expect(itemOne()).toHaveAttribute('data-line-start', '9'))
      expect(storedMode()).toBe(false)
      expect(modeTool()).toHaveFocus()
    })
  })
})
