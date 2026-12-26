// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Replace without losing the old item when the move fails.
 *
 * The item in the way is renamed to a hidden name in the same folder, the move
 * runs, and only then the old item is deleted. A move that fails puts it back.
 *
 * The hidden name starts as the in-use probe's does, so the directory watcher
 * drops it and everything below it. It must not be an `atomicWriteText` temp
 * name: the sweep at project open deletes those by age, and the old item keeps
 * its old age, so a crash between the two renames would lose it.
 */
import { randomUUID } from 'crypto'
import { rename, rm } from 'fs/promises'
import { basename, dirname } from 'path'
import { childPath } from '../../utils/childPath'
import { logger } from '../LoggingService'
import { errorCode, PROBE_NAME_PREFIX, renameBack } from './entryProbe'

/** The start of the name an item has while its replacement moves in; the tree never shows it. */
export const REPLACED_NAME_PREFIX = `${PROBE_NAME_PREFIX}old-`

/** Whether an entry name is that of an item being replaced. */
export function isReplacedName(name: string): boolean {
  return name.startsWith(REPLACED_NAME_PREFIX)
}

/** An error without the paths Node puts in its text: its code, or else its message. */
const reason = (error: unknown): string => errorCode(error) ?? (error instanceof Error ? error.message : String(error))

/**
 * Runs `move` with the item at `existingPath` out of the way, then deletes that item.
 *
 * @param existingPath - The item to replace, already checked by the caller's guards
 * @param move - Puts the new item in place; when it throws, it must leave nothing there
 * @throws the error of `move`, with the old item back under its name; when that
 *   fails too, an error that names the hidden item
 */
export async function replaceEntry(existingPath: string, move: () => Promise<void>): Promise<void> {
  const hiddenName = `${REPLACED_NAME_PREFIX}${randomUUID()}`
  const hiddenPath = childPath(dirname(existingPath), hiddenName)
  try {
    await rename(existingPath, hiddenPath)
  } catch (error) {
    throw new Error(`Failed to replace existing item: ${reason(error)}`)
  }

  try {
    await move()
  } catch (error) {
    const failure = await renameBack(hiddenPath, existingPath)
    if (!failure) throw error
    logger.error('Replace left the old item under its hidden name', undefined, { hiddenName, code: failure.code })
    throw new Error(
      `The move failed (${reason(error)}), and the old "${basename(existingPath)}" could not get its name back. ` +
        `It is now the hidden item "${hiddenName}" in the same folder – rename it back.`
    )
  }

  try {
    await rm(hiddenPath, { recursive: true, force: true })
  } catch (error) {
    // The new item is in place, so the move is done; only a hidden leftover stays.
    logger.warn('Replaced item could not be deleted', { hiddenName, code: errorCode(error) })
  }
}
