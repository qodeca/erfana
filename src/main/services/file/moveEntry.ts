// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Moves one entry, across disks too. */
import { constants } from 'fs'
import { copyFile, cp, link, rename, rm } from 'fs/promises'
import { basename, dirname } from 'path'
import { childPath } from '../../utils/childPath'
import { logger } from '../LoggingService'
import { errorCode, PROBE_NAME_PREFIX, renameBack } from './entryProbe'
import { recordEntry, type EntryRecord } from './entryRecord'
import { releaseHiddenName, takeHiddenName } from './hiddenName'
import { undoCopy } from './undoCopy'

/** The start of the name a copy has until it is complete. */
export const COPY_NAME_PREFIX = `${PROBE_NAME_PREFIX}copy-`

/** What a refused rename or link says when another program took the name meanwhile. */
const NAME_TAKEN_CODES: ReadonlySet<string> = new Set(['name-taken', 'EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR'])

/**
 * Renames `sourcePath` to `targetPath`, or – between two disks, where a rename
 * is impossible – copies it and deletes the original.
 *
 * A move that fails leaves nothing of its own at the target, so an item that
 * was set aside for it can go back.
 *
 * @param targetPath - A free path; the caller has checked it
 */
export async function moveEntry(sourcePath: string, targetPath: string, isDirectory: boolean): Promise<void> {
  try {
    await rename(sourcePath, targetPath)
    return
  } catch (error) {
    if (errorCode(error) !== 'EXDEV') throw error
  }

  // Before the copy, so that a change made while it runs counts as a change
  const original = await recordEntry(sourcePath)
  const copied = await copyToFreePath(sourcePath, targetPath, isDirectory)
  try {
    await rm(sourcePath, { recursive: true, force: true })
  } catch (deleteError) {
    await undoCopy({ sourcePath, targetPath, original, copied, deleteError })
  }
}

/**
 * Copies under a hidden name next to the target, then gives the copy its name.
 * Until then nothing at the target is touched, so a failure removes the hidden
 * copy only, never what another program put there.
 */
async function copyToFreePath(sourcePath: string, targetPath: string, isDirectory: boolean): Promise<EntryRecord> {
  const hiddenName = takeHiddenName(COPY_NAME_PREFIX)
  const hiddenPath = childPath(dirname(targetPath), hiddenName)
  try {
    if (isDirectory) {
      // Relative links stay as they are, as they do in a rename
      await cp(sourcePath, hiddenPath, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
    } else {
      await copyFile(sourcePath, hiddenPath, constants.COPYFILE_EXCL)
    }
    // While nobody else knows the name
    const copied = await recordEntry(hiddenPath)
    await giveName(hiddenPath, targetPath, isDirectory)
    return copied
  } catch (error) {
    await removeHidden(hiddenPath)
    throw error
  } finally {
    releaseHiddenName(hiddenName)
  }
}

/**
 * Gives the copy its name without replacing anything.
 *
 * A file gets it by a hard link, which the file system refuses when the name is
 * taken. A folder, and a file on a disk without hard links, is renamed after a
 * check. Known rest: in the moment between the two, a rename replaces an EMPTY
 * folder (on macOS and Linux) or, on such a disk, a file that has just appeared.
 */
async function giveName(hiddenPath: string, targetPath: string, isDirectory: boolean): Promise<void> {
  if (!isDirectory && (await linkTo(hiddenPath, targetPath))) return
  const failure = await renameBack(hiddenPath, targetPath)
  if (!failure) return
  throw NAME_TAKEN_CODES.has(failure.code) ? nameTaken(targetPath) : (failure.cause ?? new Error('The copy could not get its name'))
}

/** @returns `false` when the disk makes no hard links */
async function linkTo(hiddenPath: string, targetPath: string): Promise<boolean> {
  try {
    await link(hiddenPath, targetPath)
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw nameTaken(targetPath)
    return false
  }
  await removeHidden(hiddenPath)
  return true
}

/** The code lets a Replace that also fails name it in few words. */
const nameTaken = (targetPath: string): Error =>
  Object.assign(new Error(`An item named "${basename(targetPath)}" already exists in the target location`), { code: 'EEXIST' })

async function removeHidden(hiddenPath: string): Promise<void> {
  try {
    await rm(hiddenPath, { recursive: true, force: true })
  } catch (error) {
    logger.warn('Hidden copy could not be removed', { hiddenName: basename(hiddenPath), code: errorCode(error) })
  }
}
