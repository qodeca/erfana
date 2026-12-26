// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * View > Reload for a window that shows an HTML preview.
 *
 * The menu's own reload replaced Erfana's whole window, so the project and
 * every tab were lost when the reader only wanted the page again. This picks
 * the page the reader means: the one with keyboard focus, else the active
 * preview tab's, drawn or not – a page that failed or hangs is hidden behind
 * its message – else the one drawn in the window (at most one is).
 *
 * While a preview tab is active the reload is always taken, also when its page
 * does not exist ("Run HTML files" is off, say): reloading the window instead
 * would close the project.
 *
 * Its own module rather than a method on `PreviewViewService` for the size cap
 * the service is at (the `previewViewFocus` split).
 */
import type { PreviewLiveView } from './PreviewLiveView'

/** The part of a live view this route drives. */
export type PreviewReloadableView = Pick<PreviewLiveView, 'panelId' | 'isFocused' | 'isDrawn' | 'reload'>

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
 * @returns `reloadShown(windowId, ignoreCache, activePanelId)`: `true` when the window must not reload instead.
 */
export function createPreviewViewReload(
  deps: PreviewViewReloadDeps
): (windowId: number, ignoreCache: boolean, activePanelId?: string | null) => boolean {
  return (windowId, ignoreCache, activePanelId = null) => {
    const views = deps.registry
      .all()
      .filter(entry => entry.windowId === windowId)
      .map(entry => entry.view)
    const focused = views.find(view => view.isFocused())
    const target =
      focused ?? (activePanelId === null ? views.find(view => view.isDrawn()) : views.find(view => view.panelId === activePanelId))
    target?.reload(ignoreCache)
    return target !== undefined || activePanelId !== null
  }
}
