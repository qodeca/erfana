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
 * Without Saving" has saved them.
 */
import type { ConfirmOptions } from '../hooks/useKeyboardShortcuts'
import { editorSaveRegistry } from '../services/editorSaveRegistry'

/** One tab that is asked to close. */
export interface CloseUnsavedTabRequest {
  /** The tab's dockview panel id; its autosave waits while the question is open. */
  readonly panelId: string
  /** Read when the user asks to close, so a fresh edit counts. */
  readonly isUnsaved: boolean
  /** The file's name, for the question. */
  readonly fileName: string
  readonly showConfirm: (options: ConfirmOptions) => Promise<boolean>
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
 * Close the tab; with unsaved words only after the user says so.
 *
 * @returns whether the tab was closed
 */
export async function closeUnsavedTab(request: CloseUnsavedTabRequest): Promise<boolean> {
  const { panelId, isUnsaved, fileName, showConfirm, close } = request
  if (!isUnsaved) {
    close()
    return true
  }
  return closeAfterQuestion({
    unsavedPanelIds: [panelId],
    ask: () =>
      showConfirm({
        title: 'Unsaved Changes',
        message: `File "${fileName}" has unsaved changes. Close anyway?`,
        confirmLabel: 'Close Without Saving',
        danger: true
      }),
    close
  })
}
