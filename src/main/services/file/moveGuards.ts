// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Checks that run before a move deletes or renames anything, so that a refused
 * move leaves every file where it was.
 *
 * Items are compared by their identity on the disk (device and inode), not by
 * their text: on macOS and Windows `Docs` and `docs` are one folder.
 */
import { lstat, realpath } from 'fs/promises'
import { basename, dirname, join } from 'path'

/** Whether `path` is `container` itself, or lies anywhere below it. */
async function isSameOrInside(path: string, container: string): Promise<boolean> {
  const wanted = await lstat(container, { bigint: true })
  // The last part stays as it is: a link is an item of its own, not its target.
  let current = join(await realpath(dirname(path)), basename(path))
  for (;;) {
    const found = await lstat(current, { bigint: true })
    if (found.dev === wanted.dev && found.ino === wanted.ino) return true
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
}

/** Refuses to move a folder into itself or into one of its own subfolders. */
export async function assertNotIntoItself(sourcePath: string, targetParentPath: string): Promise<void> {
  if (await isSameOrInside(await realpath(targetParentPath), sourcePath)) {
    throw new Error('Cannot move a folder into its own subfolder')
  }
}

/**
 * Refuses a Replace whose target holds the item that is being moved: deleting
 * the target first would delete that item too, and nothing would be left.
 */
export async function assertReplaceKeepsSource(sourcePath: string, existingPath: string): Promise<void> {
  if (await isSameOrInside(sourcePath, existingPath)) {
    throw new Error(`Cannot replace "${basename(existingPath)}" because it contains the item you are moving`)
  }
}
