// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The step before a PDF or Word export: the words that are not yet saved in the
 * file's source code tab.
 *
 * An export takes the preview's page, and the preview shows the file on disk.
 * So the unsaved words are saved, and the export waits until the preview has
 * them. When that cannot be done, the user is told and the export must stop:
 * a file with the old text and a success message would hide the loss.
 *
 * @module useUnsavedWordsBeforeExport
 */
import { useCallback } from 'react'
import { saveSourceTabOf } from '../../../../services/editorSaveByFile'
import { getBasename } from '../../../../utils/fileUtils'
import type { EditorFile } from '../types'
import { EXPORT_FAILED_TITLE, EXPORT_STOP_COPY, type ExportStop } from './documentExportCopy'
import type { ToastPayload } from './useExportHandlers'
import { useShownText, type ShownText } from './useShownText'

/** How long the message stays up: it names a next step, so longer than a plain failure. */
const STOP_TOAST_MS = 8000

/**
 * @param file - The file the preview shows
 * @param showToast - Shows the message when the export must stop
 * @param checkDisk - Has the preview compare itself with the disk now
 * @returns Resolves `true` when the preview has the newest text, `false` when
 *   the export must stop: the user has been told, or closed the preview
 */
export function useUnsavedWordsBeforeExport(
  file: EditorFile | null,
  showToast: (payload: ToastPayload) => void,
  checkDisk?: () => void
): () => Promise<boolean> {
  const { waitUntilShown, isClosed } = useShownText(file?.content, checkDisk)
  const filePath = file?.path

  return useCallback(async () => {
    if (filePath === undefined) return true
    const stop = await findStop(filePath, waitUntilShown)
    if (isClosed()) return false
    if (stop === null) return true
    const message = EXPORT_STOP_COPY[stop](getBasename(filePath) || filePath)
    showToast({ title: EXPORT_FAILED_TITLE, message, type: 'error', duration: STOP_TOAST_MS })
    return false
  }, [filePath, waitUntilShown, isClosed, showToast])
}

/** Saves the words and waits for the preview; `null` when the export may go on. */
async function findStop(filePath: string, waitUntilShown: ShownText['waitUntilShown']): Promise<ExportStop | null> {
  const saved = await saveSourceTabOf(filePath)
  if (saved === 'no-tab') return null
  if (saved !== 'clean' && saved !== 'saved') return saved
  // Also for a clean tab: it may have saved itself a moment ago
  const shown = await waitUntilShown(filePath)
  if (shown === 'shown') return null
  // A deleted file keeps its page, and that page may be exported; words just saved must be on it
  return shown === 'unreadable' && saved === 'clean' ? null : 'behind'
}
