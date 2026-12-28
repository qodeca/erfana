// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Tells a rename that changes only the letter case of a name (`case.md` →
 * `Case.md`) from one that would land on another item.
 *
 * On a disk that ignores letter case the new name already "exists": it is the
 * item itself. On a disk that does not, both names can be there, and then the
 * rename must be refused, because it would replace the other item.
 */
import { lstat, readdir } from 'fs/promises'
import { basename, dirname } from 'path'

/** One spelling for names a case-insensitive disk takes as the same. */
const fold = (name: string): string => name.normalize('NFC').toLowerCase()

/**
 * Whether `newPath` is the item at `oldPath` itself under another letter case.
 *
 * The identity on the disk alone is not enough: two hard links share it, so a
 * folder that lists the new name as an item of its own is a conflict too.
 *
 * @param oldPath - The item to rename
 * @param newPath - Its new path, in the same folder
 */
export async function isOwnNameInOtherCase(oldPath: string, newPath: string): Promise<boolean> {
  const newName = basename(newPath)
  if (fold(basename(oldPath)) !== fold(newName)) return false
  if ((await readdir(dirname(oldPath))).includes(newName)) return false
  const [current, found] = await Promise.all([lstat(oldPath, { bigint: true }), lstat(newPath, { bigint: true })])
  return current.dev === found.dev && current.ino === found.ino
}
