// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Copy and Select all from the HTML preview's right-click menu (#463).
 *
 * `preview:copySelection` resolves to exactly one call: run the page's own Copy
 * command (`webContents.copy()`) on the view a panel shows. The app renderer
 * cannot reach the page's selection – the page runs in its own process – so the
 * menu asks main, and main copies inside Chromium. No text travels back.
 * `preview:selectAll` is the same route for the page's Select all.
 *
 * Its own module rather than a method on `PreviewViewService` for the size cap
 * the service is at (the `previewViewFocus` split); the service hands the
 * returned function on as its own member.
 *
 * Refusals, all answered as `false` and never as a throw:
 *   - no live view for the panel (closed, suspended, or never opened);
 *   - the view belongs to ANOTHER window – panel ids are path-derived, so two
 *     windows previewing one file mint the same id (`PreviewViewRegistry`), and
 *     a window must never act on the other window's page;
 *   - the view is being torn down, which the `PreviewLiveView` method decides.
 */
import type { PreviewLiveView } from './PreviewLiveView'

/** The part of a live view this route drives. */
export type PreviewCopyableView = Pick<PreviewLiveView, 'copySelection' | 'selectAll'>

/** A registry entry, as `PreviewViewRegistry.entry` returns it. */
export interface PreviewCopyableEntry {
  readonly view: PreviewCopyableView
  /** `BrowserWindow.id` of the window whose content view hosts this preview. */
  readonly windowId: number
}

/** What the copy route needs from the service. */
export interface PreviewViewCopyDeps {
  readonly registry: { entry(panelId: string): PreviewCopyableEntry | null }
}

/** One of the page's own edit commands, for a panel of the asking window. */
type PreviewEditRoute = (panelId: string, windowId: number) => boolean

/** The route to `command` on the live view a panel of the asking window shows. */
function editRoute(deps: PreviewViewCopyDeps, command: (view: PreviewCopyableView) => boolean): PreviewEditRoute {
  return (panelId, windowId) => {
    const entry = deps.registry.entry(panelId)
    return entry !== null && entry.windowId === windowId && command(entry.view)
  }
}

/**
 * Build the service's `copySelection`.
 *
 * @param deps - The live-view registry the panel is looked up in.
 * @returns `copySelection(panelId, windowId)`: `true` only when the page was told to copy.
 */
export function createPreviewViewCopy(deps: PreviewViewCopyDeps): PreviewEditRoute {
  return editRoute(deps, view => view.copySelection())
}

/**
 * Build the service's `selectAll`.
 *
 * @param deps - The live-view registry the panel is looked up in.
 * @returns `selectAll(panelId, windowId)`: `true` only when the page was told to select.
 */
export function createPreviewViewSelectAll(deps: PreviewViewCopyDeps): PreviewEditRoute {
  return editRoute(deps, view => view.selectAll())
}
