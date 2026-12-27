// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Find belongs to the tab in front.
 *
 * The search store is one for the window, and every open tab stays mounted. So
 * only the active tab opens Find, and Find closes when the user leaves that
 * tab: the next tab never shows the words and the count of the one before.
 */
import { useCallback, useLayoutEffect } from 'react'
import { useSearchStore } from '../stores/useSearchStore'
import { useLatestRef } from './useLatestRef'
import { useSearchKeyboard } from './useSearchKeyboard'
import type { MonacoEditorHandle } from '../components/Editor/CodeEditor'

/** Options for {@link useActivePanelSearch}. */
export interface ActivePanelSearchOptions {
  /** This tab is the one in front. */
  readonly active: boolean
  /** Takes this tab's marks of found words away. */
  readonly clearHighlights: () => void
  /** The editor whose selected words Find starts with. */
  readonly editorRef?: React.RefObject<MonacoEditorHandle | null>
}

/** Opens Find from the keyboard while the tab is in front, and closes it when the tab is left or goes away. */
export function useActivePanelSearch(options: ActivePanelSearchOptions): void {
  const { active, editorRef } = options
  const latest = useLatestRef(options)
  useSearchKeyboard({ editorRef, enabled: active })

  const leave = useCallback(() => {
    const search = useSearchStore.getState()
    if (!search.isOpen) return
    latest.current.clearHighlights()
    search.closeSearch()
    // The user chose where to go: focus must not come back to this tab
    search.savePreviousFocus(null)
  }, [latest])
  // React runs this clean-up before any new layout effect, so a tab that opens in the same
  // commit cannot reset Find before this tab has taken its marks away
  useLayoutEffect(() => (active ? leave : undefined), [active, leave])
}
