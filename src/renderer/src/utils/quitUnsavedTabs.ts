// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Unsaved tabs when the user quits: the one question that "Close All" asks, and the saves.
 *
 * Every question comes first and nothing is written before the last answer, so Cancel leaves every tab as it was.
 */
import { getFilenameFromPanelId } from '../components/Tabs/tabOperations'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'
import {
  askAboutTabs,
  hasUnsavedWords,
  saveBeforeCloseInTime,
  showNotSaved,
  type ShowUnsavedChanges
} from './closeUnsavedTab'
import { labelTabFiles } from './tabFileLabels'

/**
 * Ask Save, Don't save or Cancel, once for all tabs with unsaved words.
 *
 * Save cannot write a file that changed on disk. "Close All" keeps such a tab open; a quit would lose it, so after
 * Save these files get the question of their own: discard the changes, or cancel the quit.
 *
 * Hold the tabs' autosave around this (`editorSaveRegistry.holdAll`), or "Don't save" comes too late.
 *
 * @returns the panel ids to save, or `null` when the user cancelled
 */
export async function askAboutUnsavedTabs(showUnsavedChanges: ShowUnsavedChanges): Promise<string[] | null> {
  const unsaved = [...useProjectStore.getState().dirtyPanelIds]
  if (unsaved.length === 0) return []
  const labelOf = await labelTabFiles(unsaved, getFilenameFromPanelId)
  const answer = await askAboutTabs(unsaved, labelOf, showUnsavedChanges)
  if (answer === 'cancel') return null
  if (answer === 'discard') return []

  // Read after the answer: a file can change on disk, and a running save can end, while the question is open
  const stillUnsaved = unsaved.filter(hasUnsavedWords)
  const inConflict = stillUnsaved.filter((panelId) => editorSaveRegistry.hasConflict(panelId))
  if (inConflict.length > 0) {
    const discards = await askAboutTabs(inConflict, labelOf, showUnsavedChanges)
    if (discards !== 'discard') return null
  }
  return stillUnsaved.filter((panelId) => !inConflict.includes(panelId))
}

/**
 * Save the tabs the user chose to save, and say which ones could not be saved.
 *
 * @returns whether every word of these tabs is on disk now; if not, the app must stay open
 */
export async function saveTabsBeforeQuit(panelIds: readonly string[]): Promise<boolean> {
  if (panelIds.length === 0) return true
  const store = useProjectStore.getState()
  // A project switch that is already running owns the blocker
  const ownsBlocker = !store.isProjectChanging
  if (ownsBlocker) store.setProjectChanging(true, 'Saving open tabs…')
  try {
    const saved = await Promise.all(panelIds.map(saveBeforeCloseInTime))
    const failed = panelIds.filter((_id, index) => !saved[index])
    if (failed.length === 0) return true
    showNotSaved(failed, await labelTabFiles(panelIds, getFilenameFromPanelId), 'app')
    return false
  } finally {
    if (ownsBlocker) store.setProjectChanging(false)
  }
}
