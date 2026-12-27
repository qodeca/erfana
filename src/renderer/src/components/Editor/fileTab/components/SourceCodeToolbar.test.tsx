// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The source code tab's toolbar: formatting for Markdown only, Find, the file status and Wrap lines. */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../../../constants/testids'
import { isMacOS } from '../../../../utils/platform'
import type { MonacoEditorHandle } from '../../CodeEditor'
import { SourceCodeToolbar, type SourceCodeToolbarProps } from './SourceCodeToolbar'

vi.mock('../../../../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/platform')>()),
  isMacOS: vi.fn(() => true)
}))
const openSearch = vi.hoisted(() => vi.fn())
vi.mock('../../../../stores/useSearchStore', () => ({ useSearchStore: { getState: () => ({ openSearch }) } }))
vi.mock('../../../../utils/selectionHelpers', () => ({ getSelectedText: () => 'picked words' }))

const FORMATS = [
  ['Bold', 'formatBold', []],
  ['Italic', 'formatItalic', []],
  ['Strikethrough', 'formatStrikethrough', []],
  ['Inline code', 'formatCode', []],
  ['Insert link', 'insertLink', []],
  ['Insert image', 'insertImage', []],
  ['Heading 1', 'insertHeading', [1]],
  ['Bullet list', 'insertList', [false]],
  ['Numbered list', 'insertList', [true]]
] as const

function editorStub() {
  const names = [...new Set(FORMATS.map(([, method]) => method))]
  return Object.fromEntries(names.map((name) => [name, vi.fn()])) as Record<(typeof names)[number], ReturnType<typeof vi.fn>>
}

function props(path: string, overrides: Partial<SourceCodeToolbarProps> = {}): SourceCodeToolbarProps {
  return {
    currentFile: { path, content: 'text', modified: false },
    editorRef: { current: null },
    isAutoSaving: false,
    isReloading: false,
    wrapLines: false,
    onToggleWrapLines: vi.fn(),
    ...overrides
  }
}

const names = (): Array<string | null> => screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))

describe('SourceCodeToolbar', () => {
  beforeEach(() => {
    openSearch.mockClear()
    vi.mocked(isMacOS).mockReturnValue(true)
  })
  afterEach(() => vi.restoreAllMocks())

  it.each(['/p/main.py', '/p/page.html', '/p/logo.svg', '/p/notes.txt', '/p/Makefile'])('%s has Find and Wrap lines only', (path) => {
    render(<SourceCodeToolbar {...props(path)} />)
    expect(names()).toEqual(['Find', 'Wrap lines'])
  })

  it.each(['/p/notes.md', '/p/NOTES.MARKDOWN'])('%s has the formatting buttons before them', (path) => {
    render(<SourceCodeToolbar {...props(path)} />)
    expect(names()).toEqual([...FORMATS.map(([label]) => label), 'Find', 'Wrap lines'])
  })

  it.each(FORMATS)('%s runs the editor’s %s', (label, method, args) => {
    const editor = editorStub()
    render(<SourceCodeToolbar {...props('/p/notes.md', { editorRef: { current: editor as unknown as MonacoEditorHandle } })} />)
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(editor[method]).toHaveBeenCalledExactlyOnceWith(...args)
  })

  it('a formatting button does nothing before the editor is there', () => {
    render(<SourceCodeToolbar {...props('/p/notes.md')} />)
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Bold' }))).not.toThrow()
  })

  it('Find starts with the selected words', () => {
    render(<SourceCodeToolbar {...props('/p/main.py')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Find' }))
    expect(openSearch).toHaveBeenCalledExactlyOnceWith('picked words')
  })

  it('Wrap lines says whether it is on, and asks to switch', () => {
    const onToggleWrapLines = vi.fn()
    const { rerender } = render(<SourceCodeToolbar {...props('/p/main.py', { onToggleWrapLines })} />)
    const button = screen.getByRole('button', { name: 'Wrap lines' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(onToggleWrapLines).toHaveBeenCalledOnce()
    rerender(<SourceCodeToolbar {...props('/p/main.py', { onToggleWrapLines, wrapLines: true })} />)
    expect(screen.getByRole('button', { name: 'Wrap lines' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Open preview is the last button, after a rule, where the file has a preview – and is not there where it has none', () => {
    const onOpenPreview = vi.fn()
    const { rerender } = render(<SourceCodeToolbar {...props('/p/notes.md', { onOpenPreview })} />)
    const button = screen.getByRole('button', { name: 'Open preview' })
    expect(names().slice(-2)).toEqual(['Wrap lines', 'Open preview'])
    expect(button.previousElementSibling).toHaveClass('toolbar-separator')
    fireEvent.click(button)
    expect(onOpenPreview).toHaveBeenCalledOnce()
    rerender(<SourceCodeToolbar {...props('/p/main.py')} />)
    expect(screen.queryByRole('button', { name: 'Open preview' })).toBeNull()
  })

  it('shows Ctrl, not ⌘, in shortcut tips on Windows (#143)', () => {
    vi.mocked(isMacOS).mockReturnValue(false)
    render(<SourceCodeToolbar {...props('/p/notes.md')} />)
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('data-tip', 'Bold (Ctrl+B)')
    expect(screen.getByRole('button', { name: 'Find' })).toHaveAttribute('data-tip', 'Find (Ctrl+F)')
  })

  describe('file status', () => {
    it('keeps the live region mounted while idle (#70 / UX-1)', () => {
      render(<SourceCodeToolbar {...props('/p/main.py')} />)
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
      expect(screen.queryByTestId(TEST_IDS.MODIFIED_INDICATOR)).toBeNull()
    })

    it('announces the save and the reload, and keeps the modified dot out of the live region (QG-11a)', () => {
      const file = { path: '/p/main.py', content: 'x', modified: true }
      render(<SourceCodeToolbar {...props('/p/main.py', { currentFile: file, isAutoSaving: true, isReloading: true })} />)
      const status = screen.getByRole('status')
      expect(within(status).getByTestId(TEST_IDS.AUTOSAVE_INDICATOR)).toHaveTextContent('Auto-saving...')
      expect(within(status).getByTestId(TEST_IDS.RELOAD_INDICATOR)).toHaveTextContent('Reloaded from disk')
      const dot = screen.getByTestId(TEST_IDS.MODIFIED_INDICATOR)
      expect(status).not.toContainElement(dot)
      expect(dot).toHaveAttribute('aria-hidden', 'true')
      // Both take only free room, so no button moves when they show
      for (const shown of [dot, status]) expect(shown.parentElement).toHaveClass('erf-toolbar-overflow__pinned--yields')
    })
  })
})
