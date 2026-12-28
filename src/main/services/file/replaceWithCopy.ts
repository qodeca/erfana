// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Replaces a file in the project with a copy of a file from outside it.
 *
 * The copy is made under a temporary name in the same folder first, so a copy
 * that fails never touches the old file. Then the old file goes to the Recycle
 * Bin / Trash and the copy takes its name. A link or a hard link at that name
 * is replaced, never written through. The original is only read.
 */
import { randomUUID } from 'crypto'
import { constants } from 'fs'
import { copyFile, rename, rm } from 'fs/promises'
import { basename, dirname } from 'path'
import { AppError, ErrorCode } from '../../../shared/errors'
import { ATOMIC_TEMP_PREFIX } from '../../utils/atomicWrite'
import { childPath } from '../../utils/childPath'
import { redactedLogError } from '../../utils/redactUserInput'
import { logger } from '../LoggingService'
import { errorCode } from './entryProbe'
import type { EntryRemover } from './entryRemoval'
import { listNameConflicts, pickReplaced } from './nameConflict'
import { takePlaceOfOld } from './replaceViaTrash'

/** Errors a rename gives when another program holds the destination open */
const RENAME_BUSY_CODES: ReadonlySet<string> = new Set(['EPERM', 'EBUSY', 'EACCES'])

export interface ReplaceWithCopyRequest {
  readonly sourcePath: string
  /** The path of the file to replace, already checked by the caller */
  readonly targetPath: string
  /** Puts the old file in the trash; without it that file is overwritten for good */
  readonly trash?: EntryRemover
  /** Runs once the copy is made, before the old file is touched; a throw ends the replace */
  readonly recheck: () => Promise<void>
}

/** @throws with the old file still in its place, or in the trash when the error says so */
export async function replaceWithCopy({ sourcePath, targetPath, trash, recheck }: ReplaceWithCopyRequest): Promise<void> {
  const temporary = childPath(dirname(targetPath), `${ATOMIC_TEMP_PREFIX}${randomUUID()}`)
  const removeCopy = (): Promise<void> => rm(temporary, { force: true }).catch(() => undefined)
  try {
    await copyFile(sourcePath, temporary, constants.COPYFILE_EXCL)
    await recheck()
    if (trash) {
      const existingPath = await pathOnDisk(targetPath)
      const undone = 'the original stays where it was'
      await takePlaceOfOld(temporary, { targetPath, existingPath, trash }, { undo: removeCopy, undone })
    } else {
      await renameOver(temporary, targetPath)
    }
  } catch (error) {
    await removeCopy()
    throw error
  }
}

/** The path with the name the disk has: it may differ in letter case, and the trash keeps the name it is given. */
async function pathOnDisk(targetPath: string): Promise<string> {
  const folder = dirname(targetPath)
  const names = await listNameConflicts(folder, basename(targetPath))
  return names.length > 0 ? childPath(folder, pickReplaced(names, basename(targetPath))) : targetPath
}

async function renameOver(temporary: string, targetPath: string): Promise<void> {
  try {
    await rename(temporary, targetPath)
  } catch (error) {
    const code = errorCode(error)
    if (code === undefined || !RENAME_BUSY_CODES.has(code)) throw error
    // The error text names the temporary file; the log keeps its redacted form
    logger.warn('Replace blocked', { error: redactedLogError(error)?.message ?? String(error), code })
    throw new AppError(
      `Could not replace ${basename(targetPath)} – it may be open in another program.`,
      ErrorCode.EXTERNAL_FILE_COPY_FAILED
    )
  }
}
