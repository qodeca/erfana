// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Find in a file tab: the source code tab searches the text, the Markdown preview its page. */
import { useCallback, useEffect, useLayoutEffect, useMemo, type RefObject } from 'react'
import { useActivePanelSearch } from '../../../../hooks/useActivePanelSearch'
import { MonacoSearchProvider, PreviewSearchProvider } from '../../../../providers/search'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { useSearchStore } from '../../../../stores/useSearchStore'
import type { MonacoEditorHandle } from '../../CodeEditor'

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

/** Find in the source code tab. @returns the provider its find bar searches with */
export function useSourceSearch(editorRef: RefObject<MonacoEditorHandle>, tab: TabSearchOptions): MonacoSearchProvider {
  const provider = useMemo(() => new MonacoSearchProvider(editorRef), [editorRef])
  useTabSearch(provider, tab, editorRef)
  return provider
}

/** Find in the Markdown preview. @returns the provider its find bar searches with */
export function usePreviewSearch(previewRef: RefObject<HTMLDivElement>, tab: TabSearchOptions): PreviewSearchProvider {
  const provider = useMemo(() => new PreviewSearchProvider(previewRef), [previewRef])
  useTabSearch(provider, tab)
  return provider
}
