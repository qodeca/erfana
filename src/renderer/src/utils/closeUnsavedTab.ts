// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The one question before an editor tab with unsaved words closes.
 *
 * Every way to close a tab asks it: the tab's button and menu, the shortcut,
 * and "Close tab" in the notice of a deleted file.
 */
import type { ConfirmOptions } from '../hooks/useKeyboardShortcuts'

/** One tab that is asked to close. */
export interface CloseUnsavedTabRequest {
  /** Read when the user asks to close, so a fresh edit counts. */
  readonly isUnsaved: boolean
  /** The file's name, for the question. */
  readonly fileName: string
  readonly showConfirm: (options: ConfirmOptions) => Promise<boolean>
  readonly close: () => void
}

/**
 * Close the tab; with unsaved words only after the user says so.
 *
 * @returns whether the tab was closed
 */
export async function closeUnsavedTab(request: CloseUnsavedTabRequest): Promise<boolean> {
  const { isUnsaved, fileName, showConfirm, close } = request
  if (isUnsaved) {
    const confirmed = await showConfirm({
      title: 'Unsaved Changes',
      message: `File "${fileName}" has unsaved changes. Close anyway?`,
      confirmLabel: 'Close Without Saving',
      danger: true
    })
    if (!confirmed) return false
  }
  close()
  return true
}
