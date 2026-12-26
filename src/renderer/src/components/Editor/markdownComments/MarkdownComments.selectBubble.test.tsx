// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown Preview's Select mode, select-then-act (owner decisions
 * 2026-12-16): a click only selects, a right-click opens the menu only on what is selected, the "…"
 * bubble opens the Select menu, Enter selects and then opens, and Esc closes
 * the menu, then clears the selection, then leaves the mode – the real
 * preview, host and menu, with only the bridge mocked.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry } from '../../../services/editorSaveRegistry'
import { usePreviewCommentStore } from '../../../stores/usePreviewCommentStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { TEST_IDS } from '../../../constants/testids'
import { FILE_PATH, Harness, PANEL_ID, fileView, installApi, resetStores, setSettings } from './__test-utils__/harness'

const DOC = ['# Plan', '', 'First paragraph.', '', '- one', '- two', ''].join('\n')

const content = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture) .markdown-preview-content')!
const scroller = (): HTMLElement => document.querySelector<HTMLElement>('.markdown-preview:not(.erf-block-picture)')!
const paragraph = (): HTMLElement => content().querySelector<HTMLElement>('p[data-line-start="3"]')!
const heading = (): HTMLElement => content().querySelector<HTMLElement>('h1')!
const modeTool = (): HTMLElement => screen.getByTestId(TEST_IDS.COMMENT_TOOL_MODE)
const bubble = (): HTMLElement | null => screen.queryByTestId(TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE)
const menu = (): HTMLElement | null => screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
const storedMode = (): boolean => usePreviewCommentStore.getState().panels.get(PANEL_ID)?.mode === true

/** jsdom lays nothing out: give the scroller and the blocks boxes, so the bubble has room to show. */
function layOut(): void {
  const box = (left: number, top: number, width: number, height: number) => () => DOMRect.fromRect({ x: left, y: top, width, height })
  vi.spyOn(scroller(), 'getBoundingClientRect').mockImplementation(box(0, 0, 800, 600))
  vi.spyOn(heading(), 'getBoundingClientRect').mockImplementation(box(40, 40, 300, 30))
  vi.spyOn(paragraph(), 'getBoundingClientRect').mockImplementation(box(40, 100, 300, 20))
}

describe('Markdown Preview – select, then act (owner decisions 2026-12-16)', () => {
  let portalRoot: HTMLDivElement
  let unregister: () => void

  beforeEach(() => {
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    Element.prototype.scrollIntoView ??= vi.fn()
    resetStores()
    installApi(fileView([]), [])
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

  async function selectMode(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup()
    render(<Harness content={DOC} viewMode="preview" isActivePanel />)
    await waitFor(() => expect(paragraph()).not.toBeNull())
    layOut()
    await user.click(modeTool())
    expect(storedMode()).toBe(true)
    return user
  }

  it('a click selects the block and shows the bubble – no menu; the bubble opens the Select menu', async () => {
    const user = await selectMode()
    await user.click(paragraph())
    expect(menu()).toBeNull()
    const button = await waitFor(() => {
      const found = bubble()
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(button).toHaveAccessibleName('Actions')
    expect(button).toHaveAttribute('data-tip', 'Actions')
    // Outside the paragraph's top-right corner, one gap away (`overlayCore/actionBubble`).
    await user.click(button)
    const opened = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(opened).toHaveAccessibleName('Paragraph, line 3')
    expect(within(opened).getAllByRole('menuitem')[0]).toHaveTextContent('Add comment')
  })

  it('a click on the selected block changes nothing; a click on another moves the selection', async () => {
    const user = await selectMode()
    await user.click(paragraph())
    await waitFor(() => expect(bubble()).not.toBeNull())
    await user.click(paragraph())
    expect(menu()).toBeNull()
    await user.click(heading())
    expect(menu()).toBeNull()
    await user.click(bubble() as HTMLElement)
    expect(await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toHaveAccessibleName('H1 heading, line 1')
  })

  it('a right-click on the selected block opens its Select menu where the pointer is', async () => {
    const user = await selectMode()
    await user.click(paragraph())
    fireEvent.contextMenu(paragraph(), { button: 2, clientX: 40, clientY: 70 })
    const opened = await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(opened).toHaveAccessibleName('Paragraph, line 3')
    expect(opened).toHaveStyle({ left: '48px', top: '78px' })
  })

  it('a right-click on another block does nothing and keeps the selection', async () => {
    const user = await selectMode()
    await user.click(paragraph())
    fireEvent.contextMenu(heading(), { button: 2, clientX: 5, clientY: 5 })
    expect(menu()).toBeNull()
    await user.click(bubble() as HTMLElement)
    expect(await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toHaveAccessibleName('Paragraph, line 3')
  })

  it('a right-click with nothing selected does nothing in Select mode', async () => {
    await selectMode()
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    act(() => void paragraph().dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(menu()).toBeNull()
    expect(screen.queryByTestId(TEST_IDS.COMMENT_CONTEXT_MENU)).toBeNull()
    expect(bubble()).toBeNull()
  })

  it('Enter selects, Enter again opens the menu; Esc closes the menu, then clears the selection, then leaves the mode', async () => {
    const user = await selectMode()
    act(() => scroller().focus())
    fireEvent.mouseMove(paragraph())
    await user.keyboard('{Enter}')
    expect(menu()).toBeNull()
    await waitFor(() => expect(bubble()).not.toBeNull())
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toHaveAccessibleName('Paragraph, line 3')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(menu()).toBeNull())
    expect(bubble()).not.toBeNull()
    expect(storedMode()).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(bubble()).toBeNull())
    expect(storedMode()).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(storedMode()).toBe(false))
  })

  it('Shift+F10 opens the menu for the selected block straight away', async () => {
    const user = await selectMode()
    await user.click(paragraph())
    act(() => scroller().focus())
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(await screen.findByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toHaveAccessibleName('Paragraph, line 3')
  })
})
