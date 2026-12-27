// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The parts the Markdown preview's toolbar and the source code tab's toolbar share. */
import { Search } from 'lucide-react'
import type { MonacoEditorHandle } from '../../CodeEditor'
import { TEST_IDS } from '../../../../constants/testids'
import { useSearchStore } from '../../../../stores/useSearchStore'
import { getSelectedText } from '../../../../utils/selectionHelpers'
import { formatShortcut } from '../../../../utils/shortcutLabel'
import type { ToolbarAction, ToolbarEntry } from '../../../ToolbarOverflow/ToolbarOverflow'

export const ICON = { size: 16, strokeWidth: 2 } as const

/** A tooltip with its shortcut, in this platform's words (`Bold (⌘B)`, `Bold (Ctrl+B)`). */
export function withShortcut(title: string, shortcut: string | undefined): string {
  return shortcut ? `${title} (${shortcut})` : title
}

/** Find: opens the search overlay with the selected text, from the editor first, then the page. */
export function findAction(editorRef?: React.RefObject<MonacoEditorHandle | null>): ToolbarAction {
  const shortcut = formatShortcut('F', { mod: true })
  return {
    id: 'find',
    icon: <Search {...ICON} />,
    label: 'Find',
    title: withShortcut('Find', shortcut),
    shortcut,
    testId: TEST_IDS.TOOLBAR_BTN_SEARCH,
    className: 'toolbar-btn',
    onSelect: () => useSearchStore.getState().openSearch(getSelectedText(editorRef))
  }
}

/** An on/off button: "on" is `aria-pressed` and the pressed look. */
export function switchAction(
  action: Pick<ToolbarAction, 'id' | 'icon' | 'label' | 'testId' | 'onSelect'>,
  on: boolean
): ToolbarAction {
  return { ...action, title: action.label, pressed: on, className: `view-mode-btn ${on ? 'active' : ''}` }
}

/** Pushes what comes after it to the right end of the row. */
export const SPACER: ToolbarEntry = { kind: 'spacer', id: 'spacer', className: 'toolbar-spacer' }

/**
 * "Auto-saving..." and "Reloaded from disk". The live region is PERMANENTLY
 * mounted (pinned, so it never moves into the menu): one that enters the DOM at
 * the same moment its text appears is not announced (WCAG 2.2 4.1.3, #70 UX-1). The words
 * take only free room: a save must not move a button for a second.
 */
export function statusEntry({ isAutoSaving = false, isReloading }: { isAutoSaving?: boolean; isReloading: boolean }): ToolbarEntry {
  return {
    kind: 'pinned',
    id: 'status',
    yields: true,
    content: (
      <span className="file-status-slot" role="status">
        {isAutoSaving && (
          <span className="file-status-indicator" data-testid={TEST_IDS.AUTOSAVE_INDICATOR}>
            Auto-saving...
          </span>
        )}
        {isReloading && (
          <span className="file-status-indicator" data-testid={TEST_IDS.RELOAD_INDICATOR}>
            Reloaded from disk
          </span>
        )}
      </span>
    )
  }
}
