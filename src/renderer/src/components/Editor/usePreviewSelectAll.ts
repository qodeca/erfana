// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Cmd/Ctrl+A in the Markdown tab selects the document in the preview.
 *
 * Without this the browser engine selects the whole Erfana window: the file
 * list, the tab names and the status bar too. The preview's menu shows the same
 * shortcut on its Select all.
 */
import { useEffect } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import { isModalDialogOpen } from '../../utils/modalDialog'
import { isMacOS } from '../../utils/platform'
import { selectAllIn } from '../ContextMenu/basicPreviewMenu'

/** Where Cmd/Ctrl+A is about the text there: the editor, the terminal, an input. */
const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
/** Where nobody chose a place: the page itself, or the tab that was clicked. */
const DOCK_TAB = '.dv-tab'

/** Whether a key pressed on `target` can be about the preview that `panel` holds. */
function isAboutPreview(target: EventTarget | null, panel: Element | null): boolean {
  if (isModalDialogOpen()) return false
  if (!(target instanceof Element) || target.matches(TEXT_FIELD)) return false
  return target === document.body || target.closest(DOCK_TAB) !== null || panel?.contains(target) === true
}

/**
 * @param active - This tab is the one in front: every open tab stays mounted, and only one may answer.
 * @param preview - The preview's element, or null in a view without one.
 */
export function usePreviewSelectAll(active: boolean, preview: () => HTMLElement | null): void {
  const latest = useLatestRef(preview)
  useEffect(() => {
    if (!active) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      const modifier = isMacOS() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (!modifier || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'a' || event.defaultPrevented) return
      const root = latest.current()
      if (root === null || !isAboutPreview(event.target, root.closest('.markdown-editor-panel'))) return
      event.preventDefault()
      selectAllIn(root)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, latest])
}
