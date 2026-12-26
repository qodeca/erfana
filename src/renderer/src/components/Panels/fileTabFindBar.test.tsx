// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Find in the two file tabs. One file often has both open side by side, and
 * Find has one state for the window: only the tab in front may show the bar.
 */
import { act, render, screen } from '@testing-library/react'
import { useImperativeHandle } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../constants/testids'
import { useSearchStore } from '../../stores/useSearchStore'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'
import { SourceCodePanel } from './SourceCodePanel'

vi.mock('monaco-editor', () => ({}))
vi.mock('../Editor/CodeEditor', async () => {
  const { forwardRef } = await import('react')
  return {
    CodeEditor: forwardRef<unknown, { value: string }>(function EditorStandIn({ value }, ref) {
      useImperativeHandle(ref, () => ({ getEditor: () => null, setPositionAndReveal: () => {} }))
      return <textarea aria-label="Editor" readOnly value={value} />
    })
  }
})
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'

describe.each([
  ['source code', SourceCodePanel, () => screen.findByRole('textbox', { name: 'Editor' })],
  ['Markdown preview', MarkdownPreviewPanel, () => screen.findByRole('heading', { name: /Title/ })]
])('Find in the %s tab', (_name, Panel, loaded) => {
  let tab: FileTabHarness
  beforeEach(() => {
    ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
    tab = installFileTab(PATH, '# Title\n')
  })
  afterEach(() => {
    act(() => useSearchStore.getState().closeSearch())
    tab.restore()
  })

  it.each([
    ['shows the bar in front', true, 1],
    ['shows no bar when another tab is in front', false, 0]
  ])('%s', async (_case, isActive, bars) => {
    render(<Panel {...fileTabProps({ filePath: PATH, panelId: 'tab' }, { isActive })} />)
    await loaded()
    act(() => useSearchStore.getState().openSearch())
    expect(screen.queryAllByTestId(TEST_IDS.SEARCH_BAR)).toHaveLength(bars)
  })

  it('keeps Find open when it is asked for in the moment the text shows', async () => {
    const isLoaded = (): boolean => screen.queryByRole('textbox', { name: 'Editor' }) !== null || screen.queryByRole('heading', { name: /Title/ }) !== null
    // Runs right after the text is on the page, before React's later effects
    const onceLoaded = new MutationObserver(() => {
      if (!isLoaded()) return
      onceLoaded.disconnect()
      useSearchStore.getState().openSearch()
    })
    onceLoaded.observe(document.body, { childList: true, subtree: true })
    render(<Panel {...fileTabProps({ filePath: PATH, panelId: 'tab' })} />)
    await loaded()
    expect(await screen.findByTestId(TEST_IDS.SEARCH_BAR)).toBeInTheDocument()
  })
})
