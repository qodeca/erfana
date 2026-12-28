// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tabs Module
 *
 * Chrome-style dynamic tab components for DockviewReact:
 * - EditorTab: Custom tab with dirty indicator, close button, and context menu (Markdown preview)
 * - SourceCodeTab: EditorTab with the source code icon and name
 * - ImageTab: Simple tab for image viewer panels (read-only, no dirty state)
 * - HtmlPreviewTab: Tab for the running HTML preview panel (read-only, #74)
 * - BrowserTab: Tab for a built-in browser tab (spec 025), and NewBrowserTabButton
 * - useTabContextMenu: Hook for context menu items
 * - useTabTitle: Live panel title -> label + deleted marker (issue #70)
 * - tabOperations: Utility functions for tab management
 */

export { EditorTab, SourceCodeTab } from './EditorTab'
export { ImageTab } from './ImageTab'
export { HtmlPreviewTab } from './HtmlPreviewTab'
export { BrowserTab } from './BrowserTab'
export { NewBrowserTabButton } from './NewBrowserTabButton'
export { useTabContextMenu } from './useTabContextMenu'
export { useTabTitle } from './useTabTitle'
export type { TabTitleSource, TabTitleState } from './useTabTitle'
export {
  getEditorPanelIds,
  getOtherPanelIds,
  getDirtyPanels,
  isPanelDirty,
  closePanel,
  closePanels,
  getFilenameFromPanelId,
  buildDirtyFilesMessage
} from './tabOperations'
