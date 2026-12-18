// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The menu layer follows its main window's page (#530 QG-6): when that page
 * goes, every layer surface it opened hides (`MenuLayerHost.hideAll`).
 * Installed by `menuLayerWindows.installMenuLayer`.
 */
import type { WebContents } from 'electron'
import type { MenuLayerHost } from './MenuLayerHost'

/** What {@link hideLayerWithPage} listens on: the main window's `webContents`. */
type MainPageContents = Pick<WebContents, 'on' | 'removeListener'>

/**
 * Hide every layer surface when the main window's page goes – a main-frame
 * navigation to a new document (a reload) starts, or its renderer process is
 * gone (QG-6). The page that opened them can no longer close them, so a
 * menu or toast would otherwise stay drawn over the next page.
 *
 * @param contents - The main window's `webContents`
 * @param host - That window's layer
 * @returns The function that stops listening
 */
export function hideLayerWithPage(contents: MainPageContents, host: Pick<MenuLayerHost, 'hideAll'>): () => void {
  const onStart = (details: { readonly isMainFrame: boolean; readonly isSameDocument: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) host.hideAll()
  }
  const onGone = (): void => host.hideAll()
  contents.on('did-start-navigation', onStart)
  contents.on('render-process-gone', onGone)
  return () => {
    contents.removeListener('did-start-navigation', onStart)
    contents.removeListener('render-process-gone', onGone)
  }
}
