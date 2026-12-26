// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The toolbars of a file tab in a narrow panel (#461): buttons that do not fit
 * move into the "More actions" (…) menu, rightmost first, and every action stays
 * reachable; the comment tools, the modified dot and the live region never move.
 *
 * jsdom does no layout, so the row's width and each slot's width are stubbed
 * (as in ToolbarOverflow.test.tsx); CSS is not loaded, so gaps, padding and the
 * spacer's minimum read as 0. A stubbed ResizeObserver stands in for a splitter drag.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { MarkdownToolbar, type MarkdownToolbarProps } from './MarkdownToolbar'
import { SourceCodeToolbar, type SourceCodeToolbarProps } from './SourceCodeToolbar'
import { MORE_ACTIONS_LABEL } from '../../../ToolbarOverflow/ToolbarOverflow'
import { TEST_IDS } from '../../../../constants/testids'
import type { MonacoEditorHandle } from '../../MonacoMarkdownEditor'

vi.mock('../../../../stores/useSearchStore', () => ({
  useSearchStore: { getState: () => ({ openSearch: vi.fn() }) }
}))
vi.mock('../../../../utils/selectionHelpers', () => ({ getSelectedText: vi.fn(() => undefined) }))

const BTN = 32
const COMMENT_TOOLS = 64

let rowWidth = 2000
let resizeCallbacks: Array<() => void> = []

function widthOf(element: Element): number {
  if (!element.hasAttribute('data-overflow-id')) {
    return element.classList.contains('erf-toolbar-overflow__more') ? BTN : 0
  }
  const kind = element.getAttribute('data-overflow-kind')
  if (kind === 'spacer') return 0
  if (kind === 'pinned') return element.getAttribute('data-overflow-id') === 'comment-tools' ? COMMENT_TOOLS : 0
  return BTN
}

function resizeTo(width: number): void {
  rowWidth = width
  act(() => resizeCallbacks.forEach((callback) => callback()))
}

const FORMATTING_IDS = [
  TEST_IDS.TOOLBAR_BTN_BOLD,
  TEST_IDS.TOOLBAR_BTN_ITALIC,
  TEST_IDS.TOOLBAR_BTN_STRIKETHROUGH,
  TEST_IDS.TOOLBAR_BTN_CODE,
  TEST_IDS.TOOLBAR_BTN_LINK,
  TEST_IDS.TOOLBAR_BTN_IMAGE,
  TEST_IDS.TOOLBAR_BTN_HEADING,
  TEST_IDS.TOOLBAR_BTN_LIST,
  TEST_IDS.TOOLBAR_BTN_LIST_ORDERED
]
/** The source code toolbar of a Markdown file, left to right. */
const SOURCE_IDS = [
  ...FORMATTING_IDS,
  TEST_IDS.TOOLBAR_BTN_SEARCH,
  TEST_IDS.TOOLBAR_BTN_WRAP_LINES,
  TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW
]
/** The two buttons in the right corner take you back and forth, so they are the last to go. */
const RAISED_IDS: readonly string[] = [TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE, TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW]
/** The preview's toolbar, left to right. */
const PREVIEW_IDS = [
  TEST_IDS.TOOLBAR_BTN_SEARCH,
  TEST_IDS.TOOLBAR_BTN_FULL_WIDTH,
  TEST_IDS.TOOLBAR_BTN_EXPORT_PDF,
  TEST_IDS.TOOLBAR_BTN_EXPORT_DOCX,
  TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE
]

function previewProps(overrides: Partial<MarkdownToolbarProps> = {}): MarkdownToolbarProps {
  return {
    isReloading: false,
    isExportingPdf: false,
    isExportingDocx: false,
    fullWidth: false,
    onToggleFullWidth: vi.fn(),
    onOpenAsSource: vi.fn(),
    onExportPdf: vi.fn(),
    onExportDocx: vi.fn(),
    ...overrides
  }
}

function sourceProps(overrides: Partial<SourceCodeToolbarProps> = {}): SourceCodeToolbarProps {
  return {
    currentFile: { path: '/test/file.md', content: '# Test', modified: false },
    editorRef: { current: null },
    isAutoSaving: false,
    isReloading: false,
    wrapLines: false,
    onToggleWrapLines: vi.fn(),
    onOpenPreview: vi.fn(),
    ...overrides
  }
}

const TOOLBARS = [
  ['preview', PREVIEW_IDS, () => <MarkdownToolbar {...previewProps()} />],
  ['source code', SOURCE_IDS, () => <SourceCodeToolbar {...sourceProps()} />]
] as const

function toolbar(): HTMLElement {
  return screen.getByRole('toolbar')
}

function more(): HTMLElement {
  return within(toolbar()).getByRole('button', { name: MORE_ACTIONS_LABEL })
}

function openMenu(): HTMLElement {
  fireEvent.click(more())
  return screen.getByRole('menu')
}

/** How each action is reached: its row button, else its menu item, else not at all. */
function reachability(ids: readonly string[]): Record<string, 'row' | 'menu' | 'unreachable'> {
  const result: Record<string, 'row' | 'menu' | 'unreachable'> = {}
  const inRow = ids.filter((id) => within(toolbar()).queryByTestId(id) !== null)
  for (const id of inRow) result[id] = 'row'
  const rest = ids.filter((id) => !inRow.includes(id))
  if (rest.length === 0) return result
  const menu = openMenu()
  for (const id of rest) result[id] = within(menu).queryByTestId(`${id}-overflow-item`) ? 'menu' : 'unreachable'
  fireEvent.keyDown(menu, { key: 'Escape' })
  return result
}

describe('file tab toolbars – overflow (#461)', () => {
  beforeEach(() => {
    rowWidth = 2000
    resizeCallbacks = []
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('erf-toolbar-overflow') ? rowWidth : 0
    })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const width = widthOf(this)
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: BTN, width, height: BTN, toJSON: () => ({}) } as DOMRect
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback)
        }
        observe(): void {}
        disconnect(): void {}
      }
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  describe.each(TOOLBARS)('the %s toolbar', (_name, ids, element) => {
    it('keeps every button in the row and shows no … while everything fits', () => {
      render(element())
      resizeTo(2000)
      for (const id of ids) expect(within(toolbar()).getByTestId(id)).toBeInTheDocument()
      expect(within(toolbar()).queryByRole('button', { name: MORE_ACTIONS_LABEL })).toBeNull()
    })

    it.each([4, 3, 1])('keeps every action reachable with room for %i buttons', (room) => {
      render(element())
      resizeTo(room * BTN)
      const reach = reachability(ids)
      expect(Object.entries(reach).filter(([, how]) => how === 'unreachable')).toEqual([])
      expect(Object.values(reach)).toContain('menu')
    })

    it('moves the rightmost first, keeping a run from the left', () => {
      render(element())
      resizeTo(4 * BTN)
      const raised = ids.filter((id) => RAISED_IDS.includes(id))
      const kept = [...ids.slice(0, 3 - raised.length), ...raised]
      expect(ids.filter((id) => within(toolbar()).queryByTestId(id) !== null)).toEqual(kept)
      const buttons = within(toolbar()).getAllByRole('button')
      expect(buttons[buttons.length - 1]).toBe(more())
    })

    it('keeps the live region mounted, and the same node, while buttons move', () => {
      render(element())
      const before = within(toolbar()).getByRole('status')
      resizeTo(3 * BTN)
      expect(within(toolbar()).getByRole('status')).toBe(before)
      resizeTo(2000)
      expect(within(toolbar()).getByRole('status')).toBe(before)
    })
  })

  it('lists moved items in toolbar order with a separator between groups, never first or last', () => {
    render(<MarkdownToolbar {...previewProps()} />)
    resizeTo(1)
    const entries = [...openMenu().children].map((child) =>
      child.getAttribute('role') === 'separator' ? '|' : child.getAttribute('data-testid')
    )
    const item = (id: string): string => `${id}-overflow-item`
    const [find, fullWidth, pdf, docx, source] = PREVIEW_IDS
    expect(entries).toEqual([item(find), '|', item(fullWidth), '|', item(pdf), item(docx), '|', item(source)])
  })

  it('takes a separator with its button: none leads the row', () => {
    render(<SourceCodeToolbar {...sourceProps()} />)
    resizeTo(9 * BTN)
    // Code's, Heading's and Open preview's separators stay in the row with them; Find's left with Find.
    expect(toolbar().querySelectorAll('.toolbar-separator')).toHaveLength(3)
    expect(toolbar().querySelector('.erf-toolbar-overflow__actions')?.firstElementChild).not.toHaveClass('toolbar-separator')
  })

  it.each([
    ['Full width', (on: boolean, toggle: () => void) => <MarkdownToolbar {...previewProps({ fullWidth: on, onToggleFullWidth: toggle })} />],
    ['Wrap lines', (on: boolean, toggle: () => void) => <SourceCodeToolbar {...sourceProps({ wrapLines: on, onToggleWrapLines: toggle })} />]
  ])('%s keeps its state in the row and in the menu', (name, element) => {
    const toggle = vi.fn()
    const { rerender } = render(element(false, toggle))
    expect(within(toolbar()).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')
    rerender(element(true, toggle))
    expect(within(toolbar()).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
    resizeTo(1)
    const item = within(openMenu()).getByRole('menuitemcheckbox', { name })
    expect(item).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(item)
    expect(toggle).toHaveBeenCalledOnce()
  })

  it('runs a formatting command from the menu, with its shortcut in the shortcut column', () => {
    const formatBold = vi.fn()
    render(<SourceCodeToolbar {...sourceProps({ editorRef: { current: { formatBold } as unknown as MonacoEditorHandle } })} />)
    resizeTo(1)
    const bold = within(openMenu()).getByTestId(`${TEST_IDS.TOOLBAR_BTN_BOLD}-overflow-item`)
    expect(bold.querySelector('.context-menu-shortcut')).not.toBeNull()
    fireEvent.click(bold)
    expect(formatBold).toHaveBeenCalledOnce()
  })

  it('never moves the modified dot or the live region', () => {
    render(<SourceCodeToolbar {...sourceProps({ isAutoSaving: true, currentFile: { path: '/a.md', content: '', modified: true } })} />)
    resizeTo(1)
    expect(within(toolbar()).getByTestId(TEST_IDS.MODIFIED_INDICATOR)).toBeInTheDocument()
    expect(within(toolbar()).getByRole('status')).toContainElement(screen.getByTestId(TEST_IDS.AUTOSAVE_INDICATOR))
  })

  it('never moves the comment tools, and counts them in the width: the buttons beside them give way', () => {
    render(<MarkdownToolbar {...previewProps({ commentTools: <button type="button" data-testid="comment-tools-stub">Comments</button> })} />)
    const fits = PREVIEW_IDS.length * BTN + COMMENT_TOOLS
    resizeTo(fits - 1)
    expect(more()).toBeInTheDocument()
    resizeTo(fits)
    expect(within(toolbar()).queryByRole('button', { name: MORE_ACTIONS_LABEL })).toBeNull()
    resizeTo(1)
    expect(within(toolbar()).getByTestId('comment-tools-stub')).toBeInTheDocument()
    expect(within(openMenu()).queryByText('Comments')).toBeNull()
  })
})
