// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A rename in the project tree that takes the open tabs along (DT-041).
 *
 * A tab knows its file by path. Without this, a renamed file's tab says that
 * the file was deleted, although Erfana renamed it itself. A rename made outside
 * Erfana is not known here and still shows as a deleted file.
 *
 * Unsaved text is never lost: it is saved under the old name first, and nobody
 * can type in the tab until the rename is over. A tab whose text could not be
 * saved stays as it is, with its text and the notice about the missing file.
 */
import type { DockviewApi, IDockviewPanel } from 'dockview'
import { saveSourceTabOf } from '../../services/editorSaveByFile'
import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import { useProjectStore } from '../../stores/useProjectStore'
import { defaultPanelKind } from '../../utils/fileKinds'
import { getBasename, isStrictDescendant, pathsEqual } from '../../utils/fileUtils'
import { filePanelKindOf, openFileInPanel, type FilePanelKind } from '../../utils/openFileInPanel'
import { closePanel } from '../Tabs/tabOperations'

/** An open tab of the renamed file, or of a file in the renamed folder. */
interface AffectedTab {
  readonly panel: IDockviewPanel
  readonly kind: FilePanelKind
  readonly filePath: string
}

const HTML_NAME = /\.html?$/i

/**
 * Runs `rename` and moves the tabs of the item to its new path.
 *
 * @param api - The editor area; `null` before it is ready
 * @param oldPath - The file or folder that gets a new name
 * @param rename - Renames it on the disk and answers its new path
 * @returns The new path
 * @throws what `rename` throws; the tabs then stay as they were
 */
export async function renameWithOpenTabs(
  api: DockviewApi | null,
  oldPath: string,
  rename: () => Promise<string>
): Promise<string> {
  const tabs = api ? affectedTabs(api, oldPath) : []
  // Held tabs do not save by themselves and take no typing
  const holds = new Map(tabs.map(({ panel }) => [panel.id, editorSaveRegistry.holdAutosave(panel.id)]))
  try {
    await Promise.all(tabs.filter(isUnsaved).map(({ filePath }) => saveSourceTabOf(filePath)))
    const newPath = await rename()
    for (const tab of tabs) {
      if (!api || isUnsaved(tab)) continue
      follow(api, tab, newPath + tab.filePath.slice(oldPath.length))
      // The tab loads anew and its hold ends with it; a release now would let in typing that the load drops
      holds.delete(tab.panel.id)
    }
    return newPath
  } finally {
    for (const release of holds.values()) release()
  }
}

function affectedTabs(api: DockviewApi, oldPath: string): AffectedTab[] {
  return api.panels.flatMap((panel) => {
    const kind = filePanelKindOf(panel)
    const filePath = (panel.params as { filePath?: unknown } | undefined)?.filePath
    if (kind === null || typeof filePath !== 'string') return []
    return pathsEqual(filePath, oldPath) || isStrictDescendant(oldPath, filePath) ? [{ panel, kind, filePath }] : []
  })
}

const isUnsaved = ({ panel }: AffectedTab): boolean => useProjectStore.getState().dirtyPanelIds.has(panel.id)

/** The kind of tab for the new name: another ending can need another one. The source code tab shows any text. */
function kindAfter(kind: FilePanelKind, newPath: string): FilePanelKind {
  if (kind === 'editor' || (kind === 'preview' && HTML_NAME.test(newPath))) return kind
  return defaultPanelKind(newPath)
}

function follow(api: DockviewApi, { panel, kind, filePath }: AffectedTab, newPath: string): void {
  const newKind = kindAfter(kind, newPath)
  const isTaken = api.panels.some(
    (other) =>
      other !== panel &&
      filePanelKindOf(other) === newKind &&
      pathsEqual((other.params as { filePath?: string } | undefined)?.filePath, newPath)
  )
  // Main owns the page of an HTML preview, so that tab cannot change its file in place
  if (newKind === kind && kind !== 'preview' && !isTaken) {
    // The editor area keys a tab's content by its file, so the content loads anew in the same tab
    panel.api.updateParameters({ filePath: newPath })
    panel.api.setTitle(getBasename(newPath) || getBasename(filePath))
    return
  }
  openFileInPanel(api, newPath, { kind: newKind, replaces: panel })
  closePanel(api, panel.id)
}
