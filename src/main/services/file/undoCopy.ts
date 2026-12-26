// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Undoes a move to another disk (copy, then delete) whose delete failed. */
import { basename } from 'path'
import { logger } from '../LoggingService'
import { isUnchanged, removeRecorded, type EntryRecord } from './entryRecord'
import { errorCode } from './entryProbe'

/** What the move knows about the two items. */
export interface FailedMove {
  readonly sourcePath: string
  readonly targetPath: string
  /** The original as it was before the copy */
  readonly original: EntryRecord
  /** What the move put at the target */
  readonly copied: EntryRecord
  readonly deleteError: unknown
}

/**
 * Removes the copy, but only when the original is still complete.
 *
 * A folder's delete can stop halfway, and another program can write into the
 * original meanwhile. Then the copy is the only complete one, so it stays:
 * nothing is copied back and nothing is guessed. Logs codes only, because names
 * and paths are the user's.
 *
 * @throws always: that the move was undone, or where a copy is (name only)
 */
export async function undoCopy({ sourcePath, targetPath, original, copied, deleteError }: FailedMove): Promise<never> {
  const name = basename(sourcePath)
  logger.error('Failed to delete source during move', undefined, { code: errorCode(deleteError) })

  if (!(await isUnchanged(sourcePath, original))) {
    logger.error('Move not undone: the original is not complete, so the copy stays')
    throw new Error(
      `Move failed: Could not delete all of "${name}". The complete copy of "${name}" is in the new folder; the original may miss files.`
    )
  }

  const left = await removeRecorded(targetPath, copied)
  if (left !== null) {
    logger.error('Move undone, but not all of the copy could be removed', undefined, { code: left })
    throw new Error(`Could not move "${name}". The original is unchanged, but a copy may remain in the new folder.`)
  }
  throw new Error('Move failed: Could not delete source item. Operation rolled back.')
}
