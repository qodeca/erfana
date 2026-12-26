// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Replace without losing the old item when the move fails.
 *
 * The item in the way is renamed to a hidden name in the same folder, the move
 * runs, and only then the old item is deleted. A move that fails puts it back.
 *
 * The hidden name starts as the in-use probe's does, so the directory watcher
 * drops it and everything below it; the tree shows one that a crash left behind
 * (`hiddenName.ts`). It must not be an `atomicWriteText` temp name: the sweep at
 * project open deletes those by age, and the old item keeps its old age, so a
 * crash between the two renames would lose it.
 */
import { rename, rm } from 'fs/promises'
import { basename, dirname } from 'path'
import { childPath } from '../../utils/childPath'
import { logger } from '../LoggingService'
import { errorCode, IN_USE_CODES, PROBE_NAME_PREFIX, renameBack, type RenameBackFailure } from './entryProbe'
import { releaseHiddenName, takeHiddenName } from './hiddenName'

/** The start of the name an item has while its replacement moves in. */
export const REPLACED_NAME_PREFIX = `${PROBE_NAME_PREFIX}old-`

/** An error without the paths Node puts in its text: its code, or else its message. */
const reason = (error: unknown): string => errorCode(error) ?? (error instanceof Error ? error.message : String(error))

/** Why the item in the way could not be set aside, and what helps when a program holds it. */
function cannotReplace(name: string, error: unknown): Error {
  const isHeld = IN_USE_CODES.has(errorCode(error) ?? '')
  return new Error(
    isHeld
      ? `Could not replace "${name}": it is in use or protected (${reason(error)}). Close programs that use it, then try again.`
      : `Could not replace "${name}" (${reason(error)}).`
  )
}

/** How the user gets the old item back, by why it has no name. */
const wayBack = ({ code }: RenameBackFailure): string =>
  code === 'name-taken'
    ? 'another item has its name now, so give the old one a new name in Finder, Explorer or your file manager, with hidden files shown.'
    : 'rename it back in Finder, Explorer or your file manager, with hidden files shown.'

/**
 * Runs `move` with the item at `existingPath` out of the way, then deletes that item.
 *
 * @param existingPath - The item to replace, already checked by the caller's guards
 * @param move - Puts the new item in place; when it throws, it must leave nothing there of its own,
 *   or say in its error what it left
 * @throws the error of `move`, with the old item back under its name; when that
 *   fails too, an error that names the hidden item
 */
export async function replaceEntry(existingPath: string, move: () => Promise<void>): Promise<void> {
  const hiddenName = takeHiddenName(REPLACED_NAME_PREFIX)
  try {
    await replaceUnder(hiddenName, existingPath, move)
  } finally {
    // What is still on the disk under that name now is for the user to find
    releaseHiddenName(hiddenName)
  }
}

async function replaceUnder(hiddenName: string, existingPath: string, move: () => Promise<void>): Promise<void> {
  const hiddenPath = childPath(dirname(existingPath), hiddenName)
  try {
    await rename(existingPath, hiddenPath)
  } catch (error) {
    throw cannotReplace(basename(existingPath), error)
  }

  try {
    await move()
  } catch (error) {
    const failure = await renameBack(hiddenPath, existingPath)
    if (!failure) throw error
    logger.error('Replace left the old item under its hidden name', undefined, { hiddenName, code: failure.code })
    throw new Error(
      `The move failed (${reason(error)}), and the old "${basename(existingPath)}" could not get its name back. ` +
        `It is now the hidden item "${hiddenName}" in the same folder – ${wayBack(failure)}`
    )
  }

  try {
    await rm(hiddenPath, { recursive: true, force: true })
  } catch (error) {
    // The new item is in place, so the move is done; only a leftover stays, which the tree shows.
    logger.warn('Replaced item could not be deleted', { hiddenName, code: errorCode(error) })
  }
}
