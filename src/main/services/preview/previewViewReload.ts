// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * View > Reload for a window that shows an HTML preview.
 *
 * The menu's own reload replaced Erfana's whole window, so the project and
 * every tab were lost when the reader only wanted the page again. This picks
 * the page the reader means: the active preview tab's, else the one with
 * keyboard focus, else the one drawn in the window (at most one is).
 *
 * The active tab's own panel does the reload (`preview:reloadRequested`), as
 * for its reload key: it ends Select mode, and it opens a page that could not
 * open, which main has no view of. It asks main back through `preview:reload`,
 * so a page that hangs has its process ended. Only a focused page of another
 * tab – a second group beside the active one – is reloaded from here.
 *
 * While a preview tab is active the reload is always taken, also when nothing
 * answers ("Run HTML files" is off): reloading the window instead would close
 * the project.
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
  /** Ask the panel of a window's active preview tab to reload. */
  askPanel(panelId: string, ignoreCache: boolean, windowId: number): void
}

/**
 * Build the service's `reloadShown`.
 *
 * @param deps - The live views with the window each is in, and the way to a panel.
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
    if (activePanelId !== null && (focused === undefined || focused.panelId === activePanelId)) {
      deps.askPanel(activePanelId, ignoreCache, windowId)
      return true
    }
    const target = focused ?? views.find(view => view.isDrawn())
    target?.reload(ignoreCache)
    return target !== undefined
  }
}
