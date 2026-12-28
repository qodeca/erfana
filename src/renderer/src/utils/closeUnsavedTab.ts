// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The one question before editor tabs with unsaved words close.
 *
 * Every way to close a tab asks it: the tab's button and menu, the shortcut,
 * and "Close tab" in the notice of a deleted file. "Close Others" and "Close
 * All" ask it once for all their tabs ({@link closeUnsavedTabs}), and so does
 * quitting (`quitUnsavedTabs.ts`).
 *
 * Autosave waits while a question is open: without that, a question read for
 * longer than the autosave delay ends with the words on disk, and "Close
 * without saving" has saved them.
 */
import type { UnsavedChangesDialogConfig, UnsavedChangesDialogResult } from '../components/Dialog/types'
import { showGlobalToast } from '../components/Toast/toastService'
import type { ConfirmOptions } from '../hooks/useKeyboardShortcuts'
import { editorSaveRegistry, FLUSH_TAB_TIMEOUT_MS } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'
import { listFileNames } from './fileNameList'
import { labelTabFiles } from './tabFileLabels'

/** The question with Save, Don't save and Cancel. */
export type ShowUnsavedChanges = (config: Omit<UnsavedChangesDialogConfig, 'id'>) => Promise<UnsavedChangesDialogResult>

/** One tab that is asked to close. */
export interface CloseUnsavedTabRequest {
  /** The tab's dockview panel id; its autosave waits while the question is open. */
  readonly panelId: string
  /** Read when the user asks to close, so a fresh edit counts. */
  readonly isUnsaved: boolean
  /** The file's name, for the question. */
  readonly fileName: string
  readonly showConfirm: (options: ConfirmOptions) => Promise<boolean>
  /**
   * The question with Save, Don't save and Cancel. Without it, `showConfirm`
   * asks, and that question cannot save.
   */
  readonly showUnsavedChanges?: ShowUnsavedChanges
  readonly close: () => void
}

/** Several tabs that are asked to close at once. */
export interface CloseUnsavedTabsRequest {
  /** Every tab to close, with and without unsaved words. */
  readonly panelIds: readonly string[]
  readonly fileNameOf: (panelId: string) => string
  readonly showUnsavedChanges: ShowUnsavedChanges
  /** Closes these tabs, without a question. */
  readonly close: (panelIds: string[]) => void
}

/** Tabs with unsaved words that are asked about in one question. */
export interface CloseAfterQuestionRequest {
  /** The tabs with unsaved words. */
  readonly unsavedPanelIds: readonly string[]
  readonly ask: () => Promise<boolean>
  readonly close: () => void
}

/**
 * Ask, with the autosave of these tabs held, and close after a yes.
 *
 * The hold ends after the close, or after a no: then autosave goes on.
 *
 * @returns whether the tabs were closed
 */
export async function closeAfterQuestion({ unsavedPanelIds, ask, close }: CloseAfterQuestionRequest): Promise<boolean> {
  const releases = unsavedPanelIds.map((panelId) => editorSaveRegistry.holdAutosave(panelId))
  try {
    if (!(await ask())) return false
    close()
    return true
  } finally {
    for (const release of releases) release()
  }
}

/** Whether the tab has words that are not on disk, read now. */
export const hasUnsavedWords = (panelId: string): boolean => useProjectStore.getState().dirtyPanelIds.has(panelId)

/**
 * The one question for all these unsaved tabs.
 *
 * Save is not offered when every tab's file changed on disk: it could write none of them. When only some did, the
 * question names those.
 */
export function askAboutTabs(
  unsavedPanelIds: readonly string[],
  labelOf: (panelId: string) => string,
  showUnsavedChanges: ShowUnsavedChanges
): Promise<UnsavedChangesDialogResult> {
  const fileNames = unsavedPanelIds.map(labelOf)
  const changedOnDisk = unsavedPanelIds.filter((panelId) => editorSaveRegistry.hasConflict(panelId))
  const isConflict = changedOnDisk.length === unsavedPanelIds.length
  return showUnsavedChanges({
    fileName: fileNames.length === 1 ? fileNames[0] : `${fileNames.length} files`,
    fileNames,
    ...(isConflict || changedOnDisk.length === 0 ? {} : { changedOnDisk: changedOnDisk.map(labelOf) }),
    variant: isConflict ? 'conflict' : 'save',
    closes: 'this'
  })
}

/**
 * Write the tab's words before it closes.
 *
 * A save that was already running is awaited first. A conflict that came up
 * while the question was open stops it: the save would replace the newer file.
 *
 * @returns whether every word of the tab is on disk now
 */
async function saveBeforeClose(panelId: string): Promise<boolean> {
  await editorSaveRegistry.whenSaveSettled(panelId)
  if (!hasUnsavedWords(panelId)) return true
  if (editorSaveRegistry.hasConflict(panelId)) return false
  return (await editorSaveRegistry.save(panelId)) && !hasUnsavedWords(panelId)
}

/**
 * {@link saveBeforeClose}, given up after a while: one disk that never answers
 * must not keep the other tabs open, or leave a quit without an answer.
 */
export async function saveBeforeCloseInTime(panelId: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), FLUSH_TAB_TIMEOUT_MS)
  })
  try {
    return await Promise.race([saveBeforeClose(panelId), deadline])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Says which tabs could not be saved, and what to do now. A save by id shows no
 * toast of its own (the editorSaveRegistry contract).
 *
 * A file that changed on disk has its own message: there the user must choose a
 * version, and saving again does not help.
 *
 * @param staysOpen - what stays open because of it: the tabs, or the app that was asked to quit
 */
export function showNotSaved(
  panelIds: readonly string[],
  labelOf: (panelId: string) => string,
  staysOpen: 'tabs' | 'app' = 'tabs'
): void {
  const hasConflict = (panelId: string): boolean => editorSaveRegistry.hasConflict(panelId)
  const changedOnDisk = panelIds.filter(hasConflict)
  const failed = panelIds.filter((panelId) => !hasConflict(panelId))
  if (failed.length > 0) showSaveFailed(failed.map(labelOf), staysOpen)
  if (changedOnDisk.length === 0) return
  showGlobalToast({
    type: 'error',
    title: 'Not saved',
    message: `${listFileNames(changedOnDisk.map(labelOf))} changed on disk. Open the tab and choose which version to keep.`,
    duration: 8000
  })
}

/** The message of {@link showNotSaved} for saves that failed; a save in the tab itself shows why. */
function showSaveFailed(fileNames: readonly string[], staysOpen: 'tabs' | 'app'): void {
  const isOne = fileNames.length === 1
  const names = listFileNames(fileNames)
  const text =
    staysOpen === 'app'
      ? {
          one: 'Erfana stays open, and your changes are still in the tab.',
          several: `Erfana stays open, and your changes are still in the tabs: ${names}.`
        }
      : {
          one: 'The tab stays open, and your changes are still in it.',
          several: `The tabs stay open, and your changes are still in them: ${names}.`
        }
  showGlobalToast({
    type: 'error',
    title: `Could not save ${isOne ? fileNames[0] : `${fileNames.length} files`}`,
    message: isOne
      ? `${text.one} Save it in its tab to see the reason.`
      : `${text.several} Save each one in its tab to see the reason.`,
    duration: 8000
  })
}

/**
 * Close the tab; with unsaved words only after the user says so.
 *
 * @returns whether the tab was closed
 */
export async function closeUnsavedTab(request: CloseUnsavedTabRequest): Promise<boolean> {
  const { panelId, isUnsaved, fileName, showConfirm, showUnsavedChanges, close } = request
  if (!isUnsaved) {
    close()
    return true
  }
  if (showUnsavedChanges) {
    return closeAfterQuestion({
      unsavedPanelIds: [panelId],
      ask: async () => {
        const variant = editorSaveRegistry.hasConflict(panelId) ? 'conflict' : 'save'
        const answer = await showUnsavedChanges({ fileName, variant, closes: 'this' })
        if (answer !== 'save') return answer === 'discard'
        if (await saveBeforeCloseInTime(panelId)) return true
        showNotSaved([panelId], () => fileName)
        return false
      },
      close
    })
  }
  return closeAfterQuestion({
    unsavedPanelIds: [panelId],
    ask: () =>
      showConfirm({
        title: 'Unsaved changes',
        message: `File "${fileName}" has unsaved changes. Close anyway?`,
        confirmLabel: 'Close without saving',
        danger: true
      }),
    close
  })
}

/**
 * Close several tabs, with one question for all the unsaved ones.
 *
 * Save closes every tab whose words reached the disk. A tab whose save failed,
 * or whose file changed on disk, stays open, and a message names it.
 */
export async function closeUnsavedTabs(request: CloseUnsavedTabsRequest): Promise<void> {
  const { panelIds, fileNameOf, showUnsavedChanges, close } = request
  const unsaved = panelIds.filter(hasUnsavedWords)
  if (unsaved.length === 0) return close([...panelIds])

  let kept: readonly string[] = []
  await closeAfterQuestion({
    unsavedPanelIds: unsaved,
    ask: async () => {
      const answer = await askAboutTabs(unsaved, await labelTabFiles(unsaved, fileNameOf), showUnsavedChanges)
      if (answer !== 'save') return answer === 'discard'
      const isSaved = await Promise.all(unsaved.map(saveBeforeCloseInTime))
      // Also a tab that was clean at the question and was typed in while the others were written
      kept = panelIds.filter((panelId) => hasUnsavedWords(panelId) || isSaved[unsaved.indexOf(panelId)] === false)
      if (kept.length > 0) {
        // Labelled among all of them, so that a file has the name it had in the question
        showNotSaved(kept, await labelTabFiles([...new Set([...unsaved, ...kept])], fileNameOf))
      }
      return true
    },
    close: () => close(panelIds.filter((panelId) => !kept.includes(panelId)))
  })
}
