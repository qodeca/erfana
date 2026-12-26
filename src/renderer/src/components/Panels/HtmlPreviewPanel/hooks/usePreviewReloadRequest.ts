// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * usePreviewReloadRequest hook – View > Reload, picked with the mouse, does what
 * the reload key does (`usePreviewReloadKey`). The menu is main's; main names
 * the window's active preview tab and that tab's panel answers.
 *
 * @module usePreviewReloadRequest
 */
import { useEffect } from 'react'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { previewGateway } from '../../../../services/previewGateway'

/**
 * @param panelId - The preview panel id main knows the tab by
 * @param reload - Loads the page again, past the cache when `ignoreCache` is true; the latest one is called
 */
export function usePreviewReloadRequest(panelId: string, reload: (ignoreCache: boolean) => void): void {
  const reloadRef = useLatestRef(reload)
  useEffect(
    () =>
      previewGateway.onReloadRequested((request) => {
        if (request.panelId === panelId) reloadRef.current(request.ignoreCache)
      }),
    [panelId, reloadRef]
  )
}
