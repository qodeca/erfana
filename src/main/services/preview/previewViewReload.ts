// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * View > Reload for a window that shows an HTML preview.
 *
 * The menu's own reload replaced Erfana's whole window, so the project and
 * every tab were lost when the reader only wanted the page again. This picks
 * the page the reader means: the one with keyboard focus, else the one drawn
 * in the window – at most one is, since only the active tab is shown.
 *
 * Its own module rather than a method on `PreviewViewService` for the size cap
 * the service is at (the `previewViewFocus` split).
 */
import type { PreviewLiveView } from './PreviewLiveView'

/** The part of a live view this route drives. */
export type PreviewReloadableView = Pick<PreviewLiveView, 'isFocused' | 'isDrawn' | 'reload'>

/** What the reload route needs from the service. */
export interface PreviewViewReloadDeps {
  readonly registry: {
    all(): readonly { readonly view: PreviewReloadableView; readonly windowId: number }[]
  }
}

/**
 * Build the service's `reloadShown`.
 *
 * @param deps - The live views and the window each is in.
 * @returns `reloadShown(windowId, ignoreCache)`: `true` when a page took the reload.
 */
export function createPreviewViewReload(
  deps: PreviewViewReloadDeps
): (windowId: number, ignoreCache: boolean) => boolean {
  return (windowId, ignoreCache) => {
    const views = deps.registry
      .all()
      .filter(entry => entry.windowId === windowId)
      .map(entry => entry.view)
    const target = views.find(view => view.isFocused()) ?? views.find(view => view.isDrawn())
    if (target === undefined) return false
    target.reload(ignoreCache)
    return true
  }
}
