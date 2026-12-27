// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link FileLoadingState} in both file tabs: when the line shows, and when it does not. */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { FILE_LOADING_COPY, FILE_LOADING_DELAY_MS } from './fileLoadingCopy'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'
import { SourceCodePanel } from './SourceCodePanel'

vi.mock('monaco-editor', () => ({}))
vi.mock('../Editor/CodeEditor', async () => {
  const { forwardRef } = await import('react')
  return { CodeEditor: forwardRef<unknown, { value: string }>(({ value }, _ref) => <textarea aria-label="Editor" readOnly value={value} />) }
})
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'
const LINE = FILE_LOADING_COPY.message('notes.md')

describe.each([
  ['MarkdownPreviewPanel', MarkdownPreviewPanel],
  ['SourceCodePanel', SourceCodePanel]
])('the loading state of %s', (_name, Panel) => {
  let tab: FileTabHarness
  /** Lets the read of the file go on; until then it hangs, as on a slow disk. */
  let finishRead: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
    tab = installFileTab(PATH, 'Some words.\n')
    const read = tab.source.readText.bind(tab.source)
    const slow = new Promise<void>((resolve) => (finishRead = resolve))
    vi.spyOn(tab.source, 'readText').mockImplementation(async (...args) => {
      await slow
      return read(...args)
    })
  })
  afterEach(() => {
    tab.restore()
    vi.useRealTimers()
  })

  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const open = () => render(<Panel {...fileTabProps({ filePath: PATH, panelId: 'tab-notes' })} />)
  const endRead = async (): Promise<void> => {
    finishRead()
    await pass(0)
  }

  it('says nothing before the delay, then names the file in a status', async () => {
    open()
    await pass(FILE_LOADING_DELAY_MS - 1)
    expect(screen.queryByText(LINE)).toBeNull()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    await pass(1)
    expect(screen.getByRole('status')).toHaveTextContent(LINE)
  })

  it('is gone once the file is there', async () => {
    open()
    await pass(FILE_LOADING_DELAY_MS)
    expect(screen.getByText(LINE)).toBeInTheDocument()
    await endRead()
    expect(screen.queryByText(LINE)).toBeNull()
    expect(screen.getByTestId('editor-content')).toBeInTheDocument()
  })

  it('never shows for a fast load', async () => {
    open()
    await pass(FILE_LOADING_DELAY_MS - 1)
    await endRead()
    await pass(FILE_LOADING_DELAY_MS)
    expect(screen.queryByText(LINE)).toBeNull()
  })

  it('gives way to the load error', async () => {
    tab.disk.remove(PATH, { silent: true })
    open()
    await pass(FILE_LOADING_DELAY_MS)
    expect(screen.getByText(LINE)).toBeInTheDocument()
    await endRead()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText(LINE)).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('a tab without a file does not wait for one', async () => {
    render(<Panel {...fileTabProps({ panelId: 'tab-none' })} />)
    await pass(FILE_LOADING_DELAY_MS)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
