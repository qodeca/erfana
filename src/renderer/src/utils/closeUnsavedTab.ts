// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The one question before an editor tab with unsaved words closes.
 *
 * Every way to close a tab asks it: the tab's button and menu, the shortcut,
 * and "Close tab" in the notice of a deleted file.
 *
 * Autosave waits while a question is open: without that, a question read for
 * longer than the autosave delay ends with the words on disk, and "Close
 * without saving" has saved them.
 */
import type { UnsavedChangesDialogConfig, UnsavedChangesDialogResult } from '../components/Dialog/types'
import { showGlobalToast } from '../components/Toast/toastService'
import type { ConfirmOptions } from '../hooks/useKeyboardShortcuts'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'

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
  readonly showUnsavedChanges?: (config: Omit<UnsavedChangesDialogConfig, 'id'>) => Promise<UnsavedChangesDialogResult>
  readonly close: () => void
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

/**
 * Write the tab's words before it closes.
 *
 * A save that was already running is awaited first. A conflict that came up
 * while the question was open stops it: the save would replace the newer file.
 *
 * @returns whether every word of the tab is on disk now
 */
async function saveBeforeClose(panelId: string): Promise<boolean> {
  const isUnsaved = (): boolean => useProjectStore.getState().dirtyPanelIds.has(panelId)
  await editorSaveRegistry.whenSaveSettled(panelId)
  if (!isUnsaved()) return true
  if (editorSaveRegistry.hasConflict(panelId)) return false
  return (await editorSaveRegistry.save(panelId)) && !isUnsaved()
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
        if (await saveBeforeClose(panelId)) return true
        // A save by id shows no toast of its own (the editorSaveRegistry contract)
        showGlobalToast({
          type: 'error',
          title: `Could not save ${fileName}`,
          message: 'The tab stays open, and your changes are still in it.',
          duration: 8000
        })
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
