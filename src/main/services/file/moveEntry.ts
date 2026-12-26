// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Moves one entry, across disks too. */
import { constants } from 'fs'
import { copyFile, cp, rename, rm } from 'fs/promises'
import type { RollbackHandler } from '../../utils/RollbackHandler'
import { logger } from '../LoggingService'
import { errorCode } from './entryProbe'

/**
 * Renames `sourcePath` to `targetPath`, or – between two disks, where a rename
 * is impossible – copies it and deletes the original.
 *
 * A move that fails leaves nothing at the target, so an item that was set
 * aside for it can go back.
 *
 * @param targetPath - A free path; the caller has checked it
 */
export async function moveEntry(
  sourcePath: string,
  targetPath: string,
  isDirectory: boolean,
  rollback: RollbackHandler
): Promise<void> {
  try {
    await rename(sourcePath, targetPath)
    return
  } catch (error) {
    if (errorCode(error) !== 'EXDEV') throw error
  }

  await copyToFreePath(sourcePath, targetPath, isDirectory)
  try {
    await rm(sourcePath, { recursive: true, force: true })
  } catch (deleteError) {
    await rollback.rollbackCopyOnDeleteFailure(sourcePath, targetPath, deleteError)
  }
}

/** Copies, and removes a copy that stopped halfway. */
async function copyToFreePath(sourcePath: string, targetPath: string, isDirectory: boolean): Promise<void> {
  try {
    if (isDirectory) await cp(sourcePath, targetPath, { recursive: true, preserveTimestamps: true })
    else await copyFile(sourcePath, targetPath, constants.COPYFILE_EXCL)
  } catch (error) {
    // EEXIST: another program took the name meanwhile, and that file is not ours to remove.
    if (errorCode(error) !== 'EEXIST') {
      await rm(targetPath, { recursive: true, force: true }).catch((cleanupError: unknown) =>
        logger.warn('Half-made copy could not be removed', { code: errorCode(cleanupError) })
      )
    }
    throw error
  }
}
