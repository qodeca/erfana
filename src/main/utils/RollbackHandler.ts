// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { cp, rm } from 'fs/promises'
import { basename } from 'path'
import { logger } from '../services/LoggingService'

/**
 * RollbackHandler manages transaction rollback for file operations
 * Ensures atomic-like behavior by cleaning up partial operations on failure
 *
 * Example:
 *   const handler = new RollbackHandler()
 *   await handler.rollbackCopyOnDeleteFailure(sourcePath, targetPath)
 */
export class RollbackHandler {
  /**
   * Undo a move to another disk (copy + delete) whose delete failed.
   *
   * A folder's delete can stop halfway, so the original first gets back what it
   * lost; only then is the copy removed. When that fails, the copy may be the
   * only complete one, so it stays.
   *
   * @param sourcePath - The original, complete or in part
   * @param targetPath - The complete copy
   * @throws always: that the move was rolled back, or where the complete copy is (name only)
   */
  async rollbackCopyOnDeleteFailure(
    sourcePath: string,
    targetPath: string,
    deleteError: unknown
  ): Promise<void> {
    logger.error('Failed to delete source during move, rolling back',
      deleteError instanceof Error ? deleteError : undefined,
      { targetPath }
    )

    try {
      // `force: false` leaves everything that is still there as it is
      await cp(targetPath, sourcePath, { recursive: true, force: false, preserveTimestamps: true })
    } catch (refillError) {
      logger.error('Rollback failed: the copy stays', refillError instanceof Error ? refillError : undefined)
      const name = basename(sourcePath)
      throw new Error(
        `Move failed: Could not delete all of "${name}". The complete copy of "${name}" is in the new folder; the original may miss files.`
      )
    }

    try {
      await rm(targetPath, { recursive: true, force: true })
      logger.info('Rollback successful: Deleted copied item', { path: targetPath })
    } catch (rollbackError) {
      logger.error('Rollback failed', rollbackError instanceof Error ? rollbackError : undefined)
      // Log but don't throw - we want to throw the original error message
    }

    throw new Error('Move failed: Could not delete source file. Operation rolled back.')
  }

  /**
   * Generic rollback that deletes a file/directory
   * Used for cleaning up failed operations
   *
   * @param path - Path to delete
   * @param operationDescription - Description of the failed operation (for logging)
   */
  async rollbackDelete(path: string, operationDescription: string): Promise<void> {
    logger.error(`${operationDescription} failed, rolling back`, undefined, { path })

    try {
      await rm(path, { recursive: true, force: true })
      logger.info('Rollback successful: Deleted', { path })
    } catch (rollbackError) {
      logger.error('Rollback failed', rollbackError instanceof Error ? rollbackError : undefined)
      throw new Error(
        `${operationDescription} failed and rollback also failed. System may be in inconsistent state.`
      )
    }
  }
}
