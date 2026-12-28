// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Find in a file tab: the source code tab searches the text, the Markdown preview its page. */
import { useCallback, useEffect, useLayoutEffect, useMemo, type RefObject } from 'react'
import type * as monaco from 'monaco-editor'
import { useActivePanelSearch } from '../../../../hooks/useActivePanelSearch'
import { MonacoSearchProvider, PreviewSearchProvider } from '../../../../providers/search'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { useSearchStore } from '../../../../stores/useSearchStore'
import type { MonacoEditorHandle } from '../../CodeEditor'
import { EDITOR_PADDING } from '../../editorPadding'

/** What both finds need to know of their tab. */
export interface TabSearchOptions {
  /** The file on show; a new one starts with Find closed (FR-013). */
  readonly filePath: string | undefined
  /** This tab is the one in front. */
  readonly active: boolean
}

/** Binds a provider to its tab: Find opens in the tab in front, and the provider lives as long as the tab. */
function useTabSearch(
  provider: MonacoSearchProvider | PreviewSearchProvider,
  { filePath, active }: TabSearchOptions,
  editorRef?: RefObject<MonacoEditorHandle>
): void {
  const clearHighlights = useCallback(() => provider.clearHighlights(), [provider])
  useActivePanelSearch({ active, clearHighlights, editorRef })

  const activeRef = useLatestRef(active)
  // Before the text is painted: later, this would close a Find that was just opened on it.
  // `activeRef` is current here: its own layout effect is declared above this one
  useLayoutEffect(() => {
    // One store for the window: a tab that loads its file behind another must not close Find of the one in front
    if (activeRef.current) useSearchStore.getState().resetSearch()
    clearHighlights()
  }, [filePath, clearHighlights, activeRef])

  useEffect(() => () => provider.dispose(), [provider])
}

/**
 * The room the open find bar takes at the top of an editor, in px: the bar and
 * the same gap above and below it. Read from the page, because Monaco takes a
 * number and the sizes are design tokens (SearchBar.css). `null` without a bar.
 */
function findBarRoom(editor: monaco.editor.IStandaloneCodeEditor): number | null {
  const bar = editor.getContainerDomNode().closest('.editor-pane')?.querySelector<HTMLElement>('.search-bar')
  return bar ? bar.offsetTop * 2 + bar.offsetHeight : null
}

/**
 * While Find is open, the text starts below the find bar, so that a match on the
 * first lines can be seen. A tab that is scrolled down keeps its lines in place.
 */
function useRoomForFindBar(editorRef: RefObject<MonacoEditorHandle>, active: boolean): void {
  const isShown = useSearchStore((state) => state.isOpen) && active
  useEffect(() => {
    const editor = editorRef.current?.getEditor()
    // The bar is on the page already: it opened in this same commit
    const room = isShown && editor ? findBarRoom(editor) : null
    if (!editor || room === null) return undefined
    const extra = room - EDITOR_PADDING.top
    const move = (padding: { top: number; bottom: number }, by: number): void => {
      const top = editor.getScrollTop()
      editor.updateOptions({ padding })
      if (top > 0) editor.setScrollTop(Math.max(top + by, 0))
    }
    move({ ...EDITOR_PADDING, top: room }, extra)
    return () => move(EDITOR_PADDING, -extra)
  }, [isShown, editorRef])
}

/** Find in the source code tab. @returns the provider its find bar searches with */
export function useSourceSearch(editorRef: RefObject<MonacoEditorHandle>, tab: TabSearchOptions): MonacoSearchProvider {
  const provider = useMemo(() => new MonacoSearchProvider(editorRef), [editorRef])
  useTabSearch(provider, tab, editorRef)
  useRoomForFindBar(editorRef, tab.active)
  return provider
}

/** Find in the Markdown preview. @returns the provider its find bar searches with */
export function usePreviewSearch(previewRef: RefObject<HTMLDivElement>, tab: TabSearchOptions): PreviewSearchProvider {
  const provider = useMemo(() => new PreviewSearchProvider(previewRef), [previewRef])
  useTabSearch(provider, tab)
  return provider
}
