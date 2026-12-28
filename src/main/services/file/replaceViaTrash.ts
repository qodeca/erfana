// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Replace that sends the old item to the Recycle Bin / Trash, as the tree's
 * Delete does, so the person can get it back.
 *
 * The new item first moves in under a hidden name. Only when it is safely there
 * the old item goes to the trash – from its own path, so it keeps its name there
 * and "Put back" / "Restore" finds its folder – and the new item takes the name.
 * A move that fails therefore never touches the old item, and a trash that
 * refuses sends the new item back to where it came from.
 *
 * `replaceEntry.ts` is the variant that deletes the old item for good, and
 * `replaceWithCopy.ts` the one whose new item is a copy from outside the project.
 */
import { basename, dirname } from 'path'
import { childPath } from '../../utils/childPath'
import { logger } from '../LoggingService'
import {
  EntryGoneError,
  EntryInUseError,
  PROBE_NAME_PREFIX,
  ProbeRestoreError,
  errorCode,
  renameBack,
  type RenameBackFailure
} from './entryProbe'
import type { EntryRemover } from './entryRemoval'
import { releaseHiddenName, takeHiddenName } from './hiddenName'
import { moveEntry } from './moveEntry'

/** The start of the name the new item has until the old one is in the trash. */
export const INCOMING_NAME_PREFIX = `${PROBE_NAME_PREFIX}new-`

export interface ReplaceViaTrashRequest {
  readonly sourcePath: string
  /** Where the new item ends up; differs from `existingPath` at most in letter case */
  readonly targetPath: string
  /** The item in the way, already checked by the caller's guards */
  readonly existingPath: string
  readonly isDirectory: boolean
  /** Puts an item in the trash, or throws and leaves it where it is */
  readonly trash: EntryRemover
}

/** Moves the new item in and the old one to the trash; see the module header. */
export async function replaceViaTrash(request: ReplaceViaTrashRequest): Promise<void> {
  const hiddenName = takeHiddenName(INCOMING_NAME_PREFIX)
  try {
    await replaceUnder(hiddenName, request)
  } finally {
    releaseHiddenName(hiddenName)
  }
}

async function replaceUnder(hiddenName: string, request: ReplaceViaTrashRequest): Promise<void> {
  const { sourcePath, targetPath, isDirectory } = request
  const hiddenPath = childPath(dirname(targetPath), hiddenName)
  await moveEntry(sourcePath, hiddenPath, isDirectory)
  await takePlaceOfOld(hiddenPath, request, {
    undo: () => sendBack(hiddenPath, sourcePath, isDirectory),
    undone: 'it is back in its old folder'
  })
}

/** How the new item is taken away again when the Replace fails. */
export interface UndoReplace {
  readonly undo: () => Promise<void>
  /** What the undo left, as the end of "Could not put it in place, so …" */
  readonly undone: string
}

/**
 * Puts the old item in the trash and gives the new one, which waits beside it
 * under a hidden name, its place.
 *
 * @throws after `undo`: why the trash refused (the old item is untouched then),
 *   or that the new item did not get its name (the old one is in the trash)
 */
export async function takePlaceOfOld(
  hiddenPath: string,
  { targetPath, existingPath, trash }: Pick<ReplaceViaTrashRequest, 'targetPath' | 'existingPath' | 'trash'>,
  { undo, undone }: UndoReplace
): Promise<void> {
  try {
    await trash(existingPath)
  } catch (error) {
    // Gone meanwhile: nothing is left to replace, so the name is free
    if (!(error instanceof EntryGoneError)) {
      await undo()
      throw refusal(basename(existingPath), error)
    }
  }

  const failure = await renameBack(hiddenPath, targetPath)
  if (!failure) return
  logger.error('Replace could not give the new item its name', undefined, {
    hiddenName: basename(hiddenPath),
    code: failure.code
  })
  await undo()
  throw new Error(
    `Could not put "${basename(targetPath)}" in place, so ${undone}. The item it was to replace is in ${trashPlace()}.`
  )
}

/** Gives the new item its old place back, across disks too. */
async function sendBack(hiddenPath: string, sourcePath: string, isDirectory: boolean): Promise<void> {
  const failure = await renameBack(hiddenPath, sourcePath)
  if (!failure) return
  let last: RenameBackFailure = failure
  if (failure.code === 'EXDEV') {
    try {
      await moveEntry(hiddenPath, sourcePath, isDirectory)
      return
    } catch (error) {
      last = { code: errorCode(error) ?? 'none', cause: error }
    }
  }
  const hiddenName = basename(hiddenPath)
  logger.error('Replace left the new item under its hidden name', undefined, { hiddenName, code: last.code })
  throw new Error(
    `The replace failed, and "${basename(sourcePath)}" could not go back to its folder. ` +
      `It is now the hidden item "${hiddenName}" in the target folder – ` +
      'rename it in Finder, Explorer or your file manager, with hidden files shown.'
  )
}

const trashPlace = (): string => (process.platform === 'win32' ? 'the Recycle Bin' : 'the Trash')

/** Why nothing was replaced, in words for the person. */
function refusal(name: string, error: unknown): Error {
  // The old item now has a hidden name, and only this text says which
  if (error instanceof ProbeRestoreError) return error
  if (error instanceof EntryInUseError) {
    return new Error(`Could not replace "${name}": it is in use or protected. Close programs that use it, then try again.`)
  }
  return new Error(
    `Could not replace "${name}": it cannot go to ${trashPlace()}. Delete it in the project tree first, then try again.`,
    { cause: error }
  )
}
