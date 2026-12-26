// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * usePreviewReloadKey hook – Cmd+R / Ctrl+R reloads the page of the active
 * preview tab, wherever focus is in Erfana's window. With Shift it does what
 * View > Force Reload does: the cache is not used.
 *
 * On `window`, unlike the panel's other keys: with a failed page focus is often
 * on nothing at all. In a packaged build this listener is the key's only way to
 * the page: main keeps it from the View menu there, so that it can never reload
 * Erfana's window (`watchPackagedShortcuts` in `src/main/menu.ts`). A press
 * inside the page never reaches this window; the menu takes that one.
 *
 * The gates: only the active panel acts (dockview keeps every tab mounted), and
 * a key somebody already handled – Ctrl+R in the terminal – stays theirs.
 *
 * @module usePreviewReloadKey
 */
import { useEffect } from 'react'
import type { DockviewPanelApi } from 'dockview'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { isMacOS } from '../../../../utils/platform'
import { isPreviewReloadKey } from '../previewReloadKey'

/**
 * @param api - The panel's dockview api; without one nothing is heard
 * @param reload - Loads the page again, past the cache when `ignoreCache` is true; the latest one is called
 */
export function usePreviewReloadKey(api: Pick<DockviewPanelApi, 'isActive'> | undefined, reload: (ignoreCache: boolean) => void): void {
  const reloadRef = useLatestRef(reload)
  useEffect(() => {
    if (!api) return undefined
    const listener = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !api.isActive || !isPreviewReloadKey(event, isMacOS())) return
      event.preventDefault() // or the View menu reloads Erfana's window
      reloadRef.current(event.shiftKey)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [api, reloadRef])
}
