// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Find in the two file tabs. One file often has both open side by side, and
 * Find has one state for the window: only the tab in front may show the bar.
 */
import { act, render, screen, within } from '@testing-library/react'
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

  it('shows the bar in front', async () => {
    render(<Panel {...fileTabProps({ filePath: PATH, panelId: 'tab' })} />)
    await loaded()
    act(() => useSearchStore.getState().openSearch())
    // The bar follows the store a moment after the text shows: wait for it
    expect(await screen.findByTestId(TEST_IDS.SEARCH_BAR)).toBeInTheDocument()
  })

  it('shows no bar when the other tab of the file is in front', async () => {
    const Other = Panel === SourceCodePanel ? MarkdownPreviewPanel : SourceCodePanel
    render(
      <>
        <section aria-label="behind">
          <Panel {...fileTabProps({ filePath: PATH, panelId: 'behind' }, { isActive: false })} />
        </section>
        <section aria-label="front">
          <Other {...fileTabProps({ filePath: PATH, panelId: 'front' })} />
        </section>
      </>
    )
    await screen.findByRole('textbox', { name: 'Editor' })
    await screen.findByRole('heading', { name: /Title/ })
    act(() => useSearchStore.getState().openSearch())
    expect(await within(screen.getByRole('region', { name: 'front' })).findByTestId(TEST_IDS.SEARCH_BAR)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'behind' })).queryByTestId(TEST_IDS.SEARCH_BAR)).toBeNull()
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
