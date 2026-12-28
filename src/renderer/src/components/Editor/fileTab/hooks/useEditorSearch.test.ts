// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MonacoSearchProvider, PreviewSearchProvider } from '../../../../providers/search'
import { useSearchStore } from '../../../../stores/useSearchStore'
import type { MonacoEditorHandle } from '../../CodeEditor'
import { EDITOR_PADDING } from '../../editorPadding'
import { usePreviewSearch, useSourceSearch, type TabSearchOptions } from './useEditorSearch'

const search = () => useSearchStore.getState()

const editorRef = { current: null as unknown as MonacoEditorHandle }
const previewRef = { current: document.createElement('div') }

/** Both kinds of tab keep the same rules. */
const TABS = [
  ['source code tab', MonacoSearchProvider, (tab: TabSearchOptions) => useSourceSearch(editorRef, tab)],
  ['Markdown preview', PreviewSearchProvider, (tab: TabSearchOptions) => usePreviewSearch(previewRef, tab)]
] as const

/** Find as the user left it: open, with words, a result and an option. */
function searchFor(query: string): void {
  search().openSearch(query)
  search().updateOptions({ caseSensitive: true })
  search().setMatches([{ id: '1', line: 0, startColumn: 0, endColumn: query.length, text: query }])
  search().cacheProviderState('monaco')
}

beforeEach(() => search().resetSearch())
afterEach(() => vi.restoreAllMocks())

describe.each(TABS)('find in the %s', (_name, Provider, useSearch) => {
  /** A tab, with counters on what its provider is told. */
  function openTab(filePath: string | undefined, active = true) {
    const view = renderHook((props: { filePath: string | undefined }) => useSearch({ active, ...props }), { initialProps: { filePath } })
    const provider = view.result.current
    return { ...view, clear: vi.spyOn(provider, 'clearHighlights'), dispose: vi.spyOn(provider, 'dispose') }
  }

  it('a new file in the tab starts with Find closed, without marks and with nothing kept from the file before', () => {
    const { rerender, clear } = openTab('/project/one.md')
    searchFor('one')
    rerender({ filePath: '/project/two.md' })
    expect(search()).toMatchObject({ isOpen: false, query: '', matches: [], count: { total: 0 }, options: { caseSensitive: false } })
    expect(search().providerStates.size).toBe(0)
    expect(clear).toHaveBeenCalledOnce()
  })

  it('a tab that loads its file behind another one leaves Find of the tab in front alone', () => {
    const { rerender, clear } = openTab(undefined, false)
    searchFor('front')
    rerender({ filePath: '/project/slow.md' })
    expect(search()).toMatchObject({ isOpen: true, query: 'front', count: { total: 1 }, options: { caseSensitive: true } })
    expect(clear).toHaveBeenCalledOnce()
  })

  it('a render with the same file keeps Find, its marks and its provider', () => {
    const { rerender, result, clear, dispose } = openTab('/project/one.md')
    const before = result.current
    searchFor('one')
    rerender({ filePath: '/project/one.md' })
    expect(search()).toMatchObject({ isOpen: true, query: 'one', count: { total: 1 } })
    expect(clear).not.toHaveBeenCalled()
    expect(dispose).not.toHaveBeenCalled()
    expect(result.current).toBe(before)
  })

  it('has its own kind of provider, disposed when the tab goes away and not before', () => {
    const { rerender, unmount, result, dispose } = openTab('/project/one.md')
    expect(result.current).toBeInstanceOf(Provider)
    rerender({ filePath: '/project/two.md' })
    expect(dispose).not.toHaveBeenCalled()
    unmount()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('takes its marks away when another tab opens in front of it in the same moment', () => {
    // One commit: this tab goes behind and the new tab starts ("Open preview", "Open as source")
    const front = renderHook(
      ({ swapped }: { swapped: boolean }) => {
        const next = usePreviewSearch(previewRef, { active: swapped, filePath: swapped ? '/project/next.md' : undefined })
        return { tab: useSearch({ active: !swapped, filePath: '/project/one.md' }), next }
      },
      { initialProps: { swapped: false } }
    )
    const clear = vi.spyOn(front.result.current.tab, 'clearHighlights')
    searchFor('one')
    front.rerender({ swapped: true })
    expect(clear).toHaveBeenCalledOnce()
    expect(search().isOpen).toBe(false)
  })
})

describe('the room for the find bar in the source editor (DT-062)', () => {
  /** Any size but today's: the hook must take what the page says. */
  const BAR = { top: 10, height: 61 }
  const ROOM = BAR.top + BAR.height + BAR.top

  /** An editor in its pane, with the find bar over it, scrolled to `scrollTop`. */
  function openEditor(scrollTop: number, { withBar = true } = {}) {
    const pane = document.body.appendChild(document.createElement('div'))
    pane.className = 'editor-pane'
    const container = pane.appendChild(document.createElement('div'))
    if (withBar) {
      const bar = pane.appendChild(document.createElement('div'))
      bar.className = 'search-bar'
      Object.defineProperties(bar, { offsetTop: { value: BAR.top }, offsetHeight: { value: BAR.height } })
    }
    const editor = {
      scrollTop,
      padding: EDITOR_PADDING as { top: number; bottom: number },
      getContainerDomNode: () => container,
      getScrollTop: () => editor.scrollTop,
      setScrollTop: (top: number) => void (editor.scrollTop = top),
      updateOptions: (options: { padding: { top: number; bottom: number } }) => void (editor.padding = options.padding)
    }
    const ref = { current: { getEditor: () => editor } as unknown as MonacoEditorHandle }
    const view = renderHook(({ active }) => useSourceSearch(ref, { active, filePath: '/project/one.md' }), { initialProps: { active: true } })
    return { editor, view }
  }
  afterEach(() => document.querySelectorAll('.editor-pane').forEach((pane) => pane.remove()))

  it('starts the text below the bar, by the size the bar has on the page, and takes the room back', () => {
    const { editor } = openEditor(0)
    act(() => search().openSearch())
    expect(editor.padding).toEqual({ ...EDITOR_PADDING, top: ROOM })
    expect(editor.scrollTop).toBe(0)
    act(() => search().closeSearch())
    expect(editor.padding).toEqual(EDITOR_PADDING)
  })

  it('keeps the lines of a tab that is scrolled down in their place', () => {
    const { editor } = openEditor(300)
    act(() => search().openSearch())
    expect(editor.scrollTop).toBe(300 + ROOM - EDITOR_PADDING.top)
    act(() => search().closeSearch())
    expect(editor.scrollTop).toBe(300)
  })

  it('gives the room back when the tab goes behind another, and takes none without a bar', () => {
    const { editor, view } = openEditor(0)
    act(() => search().openSearch())
    view.rerender({ active: false })
    expect(editor.padding).toEqual(EDITOR_PADDING)

    const bare = openEditor(0, { withBar: false })
    act(() => search().openSearch())
    expect(bare.editor.padding).toEqual(EDITOR_PADDING)
  })
})
