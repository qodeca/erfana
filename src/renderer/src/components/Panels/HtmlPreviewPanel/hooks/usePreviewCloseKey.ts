// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * usePreviewCloseKey hook – Cmd+W / Ctrl+W closes the active preview tab while
 * focus is in Erfana's window, for example in the project tree right after a
 * click opened the file. A press inside the page never reaches this window;
 * main forwards that one (`usePreviewFindShortcuts`).
 *
 * @module usePreviewCloseKey
 */
import { useEffect } from 'react'
import type { DockviewPanelApi } from 'dockview'
import { isMacOS } from '../../../../utils/platform'

/**
 * @param api - The panel's dockview api; without one nothing is heard
 */
export function usePreviewCloseKey(api: Pick<DockviewPanelApi, 'isActive' | 'close'> | undefined): void {
  useEffect(() => {
    if (!api) return undefined
    const listener = (event: KeyboardEvent): void => {
      const primary = isMacOS() ? event.metaKey : event.ctrlKey
      if (event.defaultPrevented || !api.isActive || !primary || event.key !== 'w' || event.shiftKey || event.altKey) return
      event.preventDefault()
      // The next tab becomes active at once, and its own listener on `window` must not take the same press.
      event.stopImmediatePropagation()
      api.close()
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [api])
}
