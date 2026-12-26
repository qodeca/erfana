// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Find in the Markdown tab: one provider for the editor and one for the preview. */
import { useCallback, useEffect, useMemo, type RefObject } from 'react'
import { useActivePanelSearch } from '../../../../hooks/useActivePanelSearch'
import { MonacoSearchProvider, PreviewSearchProvider } from '../../../../providers/search'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { useSearchStore } from '../../../../stores/useSearchStore'
import type { MonacoEditorHandle } from '../../MonacoMarkdownEditor'

/** Options for {@link useEditorSearch}. */
export interface EditorSearchOptions {
  readonly editorRef: RefObject<MonacoEditorHandle>
  readonly previewRef: RefObject<HTMLDivElement>
  /** The file on show; a new one starts with Find closed (FR-013). */
  readonly filePath: string | undefined
  /** This tab is the one in front. */
  readonly active: boolean
}

/** @returns the providers the two find bars search with; they live as long as the tab */
export function useEditorSearch(options: EditorSearchOptions): {
  readonly monacoProvider: MonacoSearchProvider
  readonly previewProvider: PreviewSearchProvider
} {
  const { editorRef, previewRef, filePath, active } = options
  const monacoProvider = useMemo(() => new MonacoSearchProvider(editorRef), [editorRef])
  const previewProvider = useMemo(() => new PreviewSearchProvider(previewRef), [previewRef])
  const clearHighlights = useCallback(() => {
    monacoProvider.clearHighlights()
    previewProvider.clearHighlights()
  }, [monacoProvider, previewProvider])

  useActivePanelSearch({ active, clearHighlights, editorRef })

  const activeRef = useLatestRef(active)
  useEffect(() => {
    // One store for the window: a tab that loads its file behind another must not close Find of the one in front
    if (activeRef.current) useSearchStore.getState().resetSearch()
    clearHighlights()
  }, [filePath, clearHighlights, activeRef])

  useEffect(
    () => () => {
      monacoProvider.dispose()
      previewProvider.dispose()
    },
    [monacoProvider, previewProvider]
  )
  return { monacoProvider, previewProvider }
}
