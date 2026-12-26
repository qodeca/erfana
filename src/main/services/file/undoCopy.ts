// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Undoes a move to another disk (copy, then delete) whose delete did not finish. */
import { basename } from 'path'
import { logger } from '../LoggingService'
import { isUnchanged, removeRecorded, type EntryRecord } from './entryRecord'

/** What the move knows about the two items. */
export interface UnfinishedMove {
  readonly sourcePath: string
  readonly targetPath: string
  /** The original as it was before the copy */
  readonly original: EntryRecord
  /** What the move put at the target */
  readonly copied: EntryRecord
}

/**
 * Removes the copy, but only when the original is still complete.
 *
 * A folder's delete can stop halfway, and another program can write into the
 * original meanwhile. Then the copy stays: nothing is copied back and nothing
 * is guessed. Logs codes only, because names and paths are the user's.
 *
 * @throws always: that the move was undone, or where a copy is (name only)
 */
export async function undoCopy({ sourcePath, targetPath, original, copied }: UnfinishedMove): Promise<never> {
  const name = basename(sourcePath)
  if (!(await isUnchanged(sourcePath, original))) {
    logger.error('Move not undone: the original is not complete, so the copy stays')
    throw new Error(
      `Could not finish moving "${name}". A full copy is in the new folder. ` +
        'The original may miss files or hold newer changes, so compare the two before you delete one.'
    )
  }

  const left = await removeRecorded(targetPath, copied)
  if (left !== null) {
    logger.error('Move undone, but not all of the copy could be removed', undefined, { code: left })
    throw new Error(`Could not move "${name}". The original is unchanged, but a copy may remain in the new folder.`)
  }
  throw new Error('Move failed: Could not delete source item. Operation rolled back.')
}
