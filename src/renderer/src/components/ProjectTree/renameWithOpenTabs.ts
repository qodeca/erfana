// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A rename or a move in the project tree that takes the open tabs along (DT-041).
 *
 * A tab knows its file by path. Without this, the tab of a renamed or moved file
 * says that the file was deleted, although Erfana moved it itself. A change made
 * outside Erfana is not known here and still shows as a deleted file.
 *
 * Unsaved text is never lost: it is saved under the old name first, and nobody
 * can type in the tab until the move is over. A tab whose text could not be
 * saved stays as it is, with its text and the notice about the missing file.
 * The cursor, the scroll place and the prompt drafts of a tab move with it.
 */
import type { DockviewApi, IDockviewPanel } from 'dockview'
import { saveSourceTabOf } from '../../services/editorSaveByFile'
import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import { handOverTabView } from '../../services/tabViewHandover'
import { useProjectStore } from '../../stores/useProjectStore'
import { promptDraftKey, usePromptDraftStore } from '../../stores/usePromptDraftStore'
import { defaultPanelKind } from '../../utils/fileKinds'
import { getBasename, isStrictDescendant, pathsEqual } from '../../utils/fileUtils'
import {
  filePanelKindOf,
  getFilePanelId,
  getSourcePanelId,
  openFileInPanel,
  type FilePanelKind
} from '../../utils/openFileInPanel'
import { closePanel } from '../Tabs/tabOperations'

/** An open tab of the moved file, or of a file in the moved folder. */
interface AffectedTab {
  readonly panel: IDockviewPanel
  readonly kind: FilePanelKind
  readonly filePath: string
}

const HTML_NAME = /\.html?$/i

/**
 * Runs `move` and takes the tabs of the item to its new path.
 *
 * @param api - The editor area; `null` before it is ready
 * @param oldPath - The file or folder that gets a new path
 * @param move - Renames or moves it on the disk
 * @param newPathOf - The new path in the answer of `move`; `undefined` when nothing was moved
 * @returns What `move` answered
 * @throws what `move` throws; the tabs then stay as they were
 */
export async function moveWithOpenTabs<T>(
  api: DockviewApi | null,
  oldPath: string,
  move: () => Promise<T>,
  newPathOf: (answer: T) => string | undefined
): Promise<T> {
  const tabs = api ? affectedTabs(api, oldPath) : []
  // Held tabs do not save by themselves and take no typing
  const holds = new Map(tabs.map(({ panel }) => [panel.id, editorSaveRegistry.holdAutosave(panel.id)]))
  try {
    await Promise.all(tabs.filter(isUnsaved).map(({ filePath }) => saveSourceTabOf(filePath)))
    const answer = await move()
    const newPath = newPathOf(answer)
    if (!api || newPath === undefined) return answer
    // Looked up again: a tab can open or close while a large folder moves
    for (const tab of affectedTabs(api, oldPath)) {
      if (isUnsaved(tab)) continue
      follow(api, tab, newPath + tab.filePath.slice(oldPath.length))
      // The tab loads anew and its hold ends with it; a release now would let in typing that the load drops
      holds.delete(tab.panel.id)
    }
    return answer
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

function follow(api: DockviewApi, tab: AffectedTab, newPath: string): void {
  const { panel, kind, filePath } = tab
  const newKind = kindAfter(kind, newPath)
  const isTaken = api.panels.some(
    (other) =>
      other !== panel &&
      filePanelKindOf(other) === newKind &&
      pathsEqual((other.params as { filePath?: string } | undefined)?.filePath, newPath)
  )
  // Main owns the page of an HTML preview, so that tab cannot change its file in place
  if (newKind === kind && kind !== 'preview' && !isTaken) {
    if (kind !== 'image') handOverTabView(kind, filePath, newPath)
    moveDrafts(draftTabOf(tab), draftTabOf({ panel, kind, filePath: newPath }))
    // The editor area keys a tab's content by its file, so the content loads anew in the same tab.
    // The line it was opened at is done with: kept, the new content would jump back to it.
    panel.api.updateParameters({ filePath: newPath, initialLine: undefined, initialColumn: undefined, jump: undefined })
    panel.api.setTitle(getBasename(newPath) || getBasename(filePath))
    return
  }
  const shownIn = openFileInPanel(api, newPath, { kind: newKind, replaces: panel })
  if (shownIn) moveDrafts(draftTabOf(tab), draftTabOf({ panel: shownIn, kind: newKind, filePath: newPath }))
  closePanel(api, panel.id)
}

/** The tab a prompt draft is kept under: an HTML preview uses its own id, the other menus the id made from the path. */
function draftTabOf({ panel, kind, filePath }: AffectedTab): string {
  if (kind === 'preview') return panel.id
  return kind === 'editor' ? getSourcePanelId(filePath) : getFilePanelId(filePath)
}

/** Gives the prompt drafts of one tab to another. A draft the other tab already has stays. */
function moveDrafts(from: string, to: string): void {
  if (from === to) return
  const store = usePromptDraftStore.getState()
  // `{tab}|`, the part of the key that names the tab
  const prefix = promptDraftKey(from, '', '').slice(0, -1)
  for (const [key, text] of store.drafts) {
    if (!key.startsWith(prefix)) continue
    const movedKey = to + key.slice(from.length)
    if (store.get(movedKey) === '') store.set(movedKey, text)
  }
  store.forgetTab(from)
}
