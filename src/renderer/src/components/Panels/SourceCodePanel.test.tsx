// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link SourceCodePanel}: the text it shows, line wrapping, and going to a
 * line. Saving is proven in `useSourceDocument.test.tsx` and in the
 * `.blockedSave` and `.deletedRecover` files.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useImperativeHandle } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../constants/testids'
import { handOverTabView } from '../../services/tabViewHandover'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { SourceCodePanel, type SourceCodePanelParams } from './SourceCodePanel'

vi.mock('monaco-editor', () => ({}))
const reveal = vi.hoisted(() => vi.fn())
/** The cursor, selection and scroll place of the editor on screen, and what an editor was put back to. */
const view = vi.hoisted(() => ({ now: { cursorState: ['line 40'] }, restored: vi.fn() }))
/** What a format button did to the editor, in order. */
const steps = vi.hoisted(() => [] as string[])
interface EditorStandInProps {
  value: string
  wrapLines?: boolean
  onEditorMount?: (editor: unknown) => void
}
vi.mock('../Editor/CodeEditor', async () => {
  const { forwardRef } = await import('react')
  return {
    CodeEditor: forwardRef<unknown, EditorStandInProps>(function EditorStandIn({ value, wrapLines, onEditorMount }, ref) {
      const editor = {
        getValue: () => value,
        deltaDecorations: () => [],
        updateOptions: () => {},
        saveViewState: () => view.now,
        restoreViewState: view.restored,
        pushUndoStop: () => steps.push('stop'),
        focus: () => steps.push('focus')
      }
      useImperativeHandle(ref, () => ({ getEditor: () => editor, setPositionAndReveal: reveal, formatBold: () => steps.push('edit') }))
      // Monaco mounts once, after the panel's first render of the file.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => onEditorMount?.(editor), [])
      return <textarea aria-label="Editor" data-wrap={wrapLines ? 'on' : 'off'} readOnly value={value} />
    })
  }
})
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/main.py'
const CODE = 'print("hello")\n'

describe('SourceCodePanel', () => {
  let tab: FileTabHarness
  beforeEach(() => {
    reveal.mockClear()
    view.restored.mockClear()
    steps.length = 0
    tab = installFileTab(PATH, CODE)
  })
  afterEach(() => tab.restore())

  const props = (params: SourceCodePanelParams = {}) => fileTabProps({ filePath: PATH, panelId: 'editor-main', ...params })
  const editor = (): Promise<HTMLElement> => screen.findByRole('textbox', { name: 'Editor' })

  it('shows the file as text, with no preview beside it', async () => {
    render(<SourceCodePanel {...props()} />)
    expect(await editor()).toHaveValue(CODE)
    expect(screen.getByRole('region', { name: 'Source code' })).toBeInTheDocument()
    expect(screen.queryByTestId('preview-pane')).toBeNull()
  })

  it('scrolls long lines sideways until Wrap lines is pressed, and again after a second press', async () => {
    render(<SourceCodePanel {...props()} />)
    expect(await editor()).toHaveAttribute('data-wrap', 'off')
    fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }))
    expect(await editor()).toHaveAttribute('data-wrap', 'on')
    fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }))
    expect(await editor()).toHaveAttribute('data-wrap', 'off')
  })

  it('opens at the line and column it was asked for', async () => {
    render(<SourceCodePanel {...props({ initialLine: 12, initialColumn: 3 })} />)
    await waitFor(() => expect(reveal).toHaveBeenCalledExactlyOnceWith(12, 3))
  })

  it('keeps the cursor and the scroll place when its file is renamed, and a file opened later starts at the top', async () => {
    const renamed = '/project/app.py'
    tab.disk.write(renamed, CODE, { silent: true })
    const old = render(<SourceCodePanel {...props()} />)
    await editor()
    expect(view.restored).not.toHaveBeenCalled()

    handOverTabView('editor', PATH, renamed)
    old.unmount()
    const next = render(<SourceCodePanel {...props({ filePath: renamed })} />)
    await editor()
    expect(view.restored).toHaveBeenCalledExactlyOnceWith(view.now)

    next.unmount()
    render(<SourceCodePanel {...props({ filePath: renamed })} />)
    await editor()
    expect(view.restored).toHaveBeenCalledOnce()
  })

  it('stays at the top when no line was asked for', async () => {
    render(<SourceCodePanel {...props()} />)
    await editor()
    expect(reveal).not.toHaveBeenCalled()
  })

  it('goes to a line asked for later, the same line twice too', async () => {
    const first = props({ initialLine: 2 })
    const { rerender } = render(<SourceCodePanel {...first} />)
    await waitFor(() => expect(reveal).toHaveBeenCalledOnce())
    for (let asked = 0; asked < 2; asked += 1) {
      rerender(<SourceCodePanel {...first} params={{ ...first.params, jump: { line: 9 } }} />)
    }
    expect(reveal.mock.calls.map(([line]) => line)).toEqual([2, 9, 9])
  })
  it('Open preview goes to the preview tab of a Markdown file, and a code file has no such button', async () => {
    const path = '/project/notes.md'
    tab.disk.write(path, '# Notes\n', { silent: true })
    const { unmount } = render(<SourceCodePanel {...props({ filePath: path })} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open preview' }))
    expect(tab.addPanel).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ component: 'markdownPreview', params: expect.objectContaining({ filePath: path }) })
    )
    unmount()
    render(<SourceCodePanel {...props()} />)
    await editor()
    expect(screen.queryByRole('button', { name: 'Open preview' })).toBeNull()
  })

  it('makes a format button one undo step of its own, and gives the focus back to the text', async () => {
    const path = '/project/notes.md'
    tab.disk.write(path, 'word\n', { silent: true })
    render(<SourceCodePanel {...props({ filePath: path })} />)
    await editor()
    steps.length = 0

    fireEvent.click(screen.getByRole('button', { name: /^Bold/ }))

    expect(steps).toEqual(['stop', 'edit', 'stop', 'focus'])
  })

  it('OD-03 nothing of comments in the source of a commented Markdown file: the raw block, and no tool, count or icon', async () => {
    const path = '/project/notes.md'
    const commented = '<!-- erfana-comment -->\nSome words.\n'
    tab.disk.write(path, commented, { silent: true })
    render(<SourceCodePanel {...props({ filePath: path })} />)
    expect(await editor()).toHaveValue(commented)
    for (const id of [TEST_IDS.COMMENT_TOOL_MODE, TEST_IDS.COMMENT_TOOL_LIST, TEST_IDS.COMMENT_TOOL_ICONS]) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
  })
})
