// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { cp, lstat } from 'fs/promises'
import { basename, relative } from 'path'
import { removeRecorded, type CopyRecord } from '../services/file/copyRecord'
import { errorCode } from '../services/file/entryProbe'
import { logger } from '../services/LoggingService'

const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false)

/** Undoes a move to another disk whose last step failed. Logs codes only: names and paths are the user's. */
export class RollbackHandler {
  /**
   * Undo a move to another disk (copy + delete) whose delete failed.
   *
   * A folder's delete can stop halfway, so the original first gets back what it
   * lost; only then is the copy removed. When that fails, the copy may be the
   * only complete one, so it stays. Only what the move itself copied is read
   * back or removed.
   *
   * @param sourcePath - The original, complete or in part
   * @param targetPath - The complete copy
   * @param copied - What the move put there
   * @throws always: that the move was rolled back, or where a copy is (name only)
   */
  async rollbackCopyOnDeleteFailure(
    sourcePath: string,
    targetPath: string,
    copied: CopyRecord,
    deleteError: unknown
  ): Promise<void> {
    const name = basename(sourcePath)
    logger.error('Failed to delete source during move, rolling back', undefined, { code: errorCode(deleteError) })

    try {
      await cp(targetPath, sourcePath, {
        recursive: true,
        preserveTimestamps: true,
        verbatimSymlinks: true,
        // Everything that is still there stays as it is; a folder is entered
        filter: async (from, to) => {
          if (!copied.has(relative(targetPath, from))) return false
          return (await lstat(from)).isDirectory() || !(await exists(to))
        }
      })
    } catch (refillError) {
      logger.error('Rollback failed: the copy stays', undefined, { code: errorCode(refillError) })
      throw new Error(
        `Move failed: Could not delete all of "${name}". The complete copy of "${name}" is in the new folder; the original may miss files.`
      )
    }

    const left = await removeRecorded(targetPath, copied)
    if (left !== null) {
      logger.error('Rollback could not remove all of the copy', undefined, { code: left })
      throw new Error(`Could not move "${name}". The original is unchanged, but a copy may remain in the new folder.`)
    }
    logger.info('Rollback successful: removed the copy')
    throw new Error('Move failed: Could not delete source item. Operation rolled back.')
  }
}
