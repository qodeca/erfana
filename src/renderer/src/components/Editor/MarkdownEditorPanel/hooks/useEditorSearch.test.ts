// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MonacoSearchProvider, PreviewSearchProvider } from '../../../../providers/search'
import { useSearchStore } from '../../../../stores/useSearchStore'
import type { MonacoEditorHandle } from '../../MonacoMarkdownEditor'
import { useEditorSearch } from './useEditorSearch'

const search = () => useSearchStore.getState()

/** A Markdown tab in front, with counters on what its two providers are told. */
function openTab(filePath: string | undefined, active = true) {
  const editorRef = { current: null as unknown as MonacoEditorHandle }
  const previewRef = { current: document.createElement('div') }
  const view = renderHook((props) => useEditorSearch({ editorRef, previewRef, active, ...props }), {
    initialProps: { filePath } as { filePath: string | undefined; active?: boolean }
  })
  const { monacoProvider, previewProvider } = view.result.current
  const spies = {
    clearEditor: vi.spyOn(monacoProvider, 'clearHighlights'),
    clearPreview: vi.spyOn(previewProvider, 'clearHighlights'),
    disposeEditor: vi.spyOn(monacoProvider, 'dispose'),
    disposePreview: vi.spyOn(previewProvider, 'dispose')
  }
  return { ...view, ...spies }
}

/** Find as the user left it: open, with words, a result and an option. */
function searchFor(query: string): void {
  search().openSearch(query)
  search().updateOptions({ caseSensitive: true })
  search().setMatches([{ id: '1', line: 0, startColumn: 0, endColumn: query.length, text: query }])
  search().cacheProviderState('monaco')
}

beforeEach(() => search().resetSearch())
afterEach(() => vi.restoreAllMocks())

describe('useEditorSearch', () => {
  it('a new file in the tab starts with Find closed and nothing kept from the file before', () => {
    const { rerender } = openTab('/project/one.md')
    searchFor('one')
    rerender({ filePath: '/project/two.md' })
    expect(search()).toMatchObject({
      isOpen: false,
      query: '',
      matches: [],
      count: { total: 0 },
      options: { caseSensitive: false }
    })
    expect(search().providerStates.size).toBe(0)
  })

  it('a new file takes the marks away in the editor and in the preview', () => {
    const { rerender, clearEditor, clearPreview } = openTab('/project/one.md')
    rerender({ filePath: '/project/two.md' })
    expect(clearEditor).toHaveBeenCalledOnce()
    expect(clearPreview).toHaveBeenCalledOnce()
  })

  it('a tab that loads its file behind another one leaves Find of the tab in front alone', () => {
    const { rerender, clearEditor, clearPreview } = openTab(undefined, false)
    searchFor('front')
    rerender({ filePath: '/project/slow.md' })
    expect(search()).toMatchObject({ isOpen: true, query: 'front', count: { total: 1 }, options: { caseSensitive: true } })
    expect(clearEditor).toHaveBeenCalledOnce()
    expect(clearPreview).toHaveBeenCalledOnce()
  })

  it('a render with the same file keeps Find, its marks and its providers', () => {
    const { rerender, result, clearEditor, clearPreview, disposeEditor } = openTab('/project/one.md')
    const before = result.current
    searchFor('one')
    rerender({ filePath: '/project/one.md' })
    expect(search()).toMatchObject({ isOpen: true, query: 'one', count: { total: 1 } })
    expect(clearEditor).not.toHaveBeenCalled()
    expect(clearPreview).not.toHaveBeenCalled()
    expect(disposeEditor).not.toHaveBeenCalled()
    expect(result.current.monacoProvider).toBe(before.monacoProvider)
    expect(result.current.previewProvider).toBe(before.previewProvider)
  })

  it('disposes both providers when the tab goes away, and not before', () => {
    const { rerender, unmount, disposeEditor, disposePreview } = openTab('/project/one.md')
    rerender({ filePath: '/project/two.md' })
    expect(disposeEditor).not.toHaveBeenCalled()
    expect(disposePreview).not.toHaveBeenCalled()
    unmount()
    expect(disposeEditor).toHaveBeenCalledOnce()
    expect(disposePreview).toHaveBeenCalledOnce()
  })

  it('gives the editor provider and the preview provider', () => {
    const { result } = openTab('/project/one.md')
    expect(result.current.monacoProvider).toBeInstanceOf(MonacoSearchProvider)
    expect(result.current.previewProvider).toBeInstanceOf(PreviewSearchProvider)
  })
})
