// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Save the source code tab of a file, by the file's path.
 *
 * The {@link editorSaveRegistry} saves a tab by its panel id. A preview knows
 * only its file, so this module finds the tab and answers what became of its
 * unsaved words. Only tabs of this window are seen.
 *
 * @module services/editorSaveByFile
 */
import { useProjectStore } from '../stores/useProjectStore'
import { findEditorTabsShowing } from '../utils/openFileInPanel'
import { editorSaveRegistry, FLUSH_TAB_TIMEOUT_MS, type SaveIfUnchangedResult } from './editorSaveRegistry'

/**
 * What became of the file's unsaved words: a {@link SaveIfUnchangedResult} of
 * its tab (`failed` also when it did not answer in time), or
 *
 * - `no-tab` – no source code tab shows the file;
 * - `clean` – there was nothing to save;
 * - `several` – more than one tab holds unsaved words. Nothing was written: one
 *   save would overwrite the other's.
 */
export type FileSaveOutcome = SaveIfUnchangedResult | 'no-tab' | 'clean' | 'several'

/**
 * Saves the unsaved words of the source code tab that shows a file, under the
 * rules of an autosave: the user asked for something else, so a newer text on
 * disk is never overwritten and a deleted file never comes back. The tab's
 * autosave is held meanwhile, and one that is already writing ends first.
 *
 * @param filePath - Project-space path of the file
 * @param timeoutMs - How long all of it may take before it counts as failed
 * @returns The outcome; never rejects
 */
export async function saveSourceTabOf(filePath: string, timeoutMs: number = FLUSH_TAB_TIMEOUT_MS): Promise<FileSaveOutcome> {
  const { dockviewApi } = useProjectStore.getState()
  const tabIds = dockviewApi ? findEditorTabsShowing(dockviewApi, filePath).map((panel) => panel.id) : []
  if (tabIds.length === 0) return 'no-tab'

  const [panelId, ...others] = tabIds.filter(isDirty)
  if (panelId === undefined) return 'clean'
  if (others.length > 0) return 'several'

  const release = editorSaveRegistry.holdAutosave(panelId)
  try {
    return await saveHeldTab(panelId, Date.now() + timeoutMs)
  } finally {
    release()
  }
}

/** Saves one tab whose autosave is held; past `deadline` nothing more is started. */
async function saveHeldTab(panelId: string, deadline: number): Promise<SaveIfUnchangedResult> {
  const settled = editorSaveRegistry.whenSaveSettled(panelId).then(() => true)
  if (!(await answerBy(deadline, settled, false))) return 'failed'
  // The save that was in flight may have written everything, or met a conflict
  if (!isDirty(panelId)) return 'saved'
  if (editorSaveRegistry.hasConflict(panelId)) return 'blocked'

  const outcome = await answerBy(deadline, editorSaveRegistry.saveIfUnchanged(panelId), 'failed')
  return outcome === 'saved' && isDirty(panelId) ? 'failed' : outcome
}

/** Whether the tab holds unsaved words now. */
function isDirty(panelId: string): boolean {
  return useProjectStore.getState().dirtyPanelIds.has(panelId)
}

/** The answer of `work`, or `late` when it has none by `deadline`. */
async function answerBy<T>(deadline: number, work: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeUp = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), Math.max(0, deadline - Date.now()))
  })
  try {
    return await Promise.race([work, timeUp])
  } finally {
    clearTimeout(timer)
  }
}
