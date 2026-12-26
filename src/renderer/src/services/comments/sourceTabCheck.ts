// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * After a preview wrote a comment into a file: have the source code tabs of
 * that file look at the disk.
 *
 * Main writes the comment, so an open source code tab hears of it only from its
 * file watch, whose word can come late or never. Until then the tab holds the
 * text from before the comment, and the user's own save – which writes without
 * a check – would take the comment out of the file again.
 *
 * @module services/comments/sourceTabCheck
 */
import { useProjectStore } from '../../stores/useProjectStore'
import { findEditorTabsShowing } from '../../utils/openFileInPanel'
import { editorSaveRegistry } from '../editorSaveRegistry'

/**
 * Has every source code tab of the file compare itself with the disk. A tab
 * without edits takes the new text; a tab with edits keeps them and asks which
 * version to keep.
 *
 * @param filePath - Project-space path of the written file.
 */
export function checkSourceTabs(filePath: string): void {
  const { dockviewApi } = useProjectStore.getState()
  if (!dockviewApi) return
  for (const panel of findEditorTabsShowing(dockviewApi, filePath)) editorSaveRegistry.checkDisk(panel.id)
}
