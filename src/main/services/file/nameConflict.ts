// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Name conflicts in a folder, without regard to letter case.
 *
 * `Docs` and `docs` are one item on most macOS and Windows disks and two on
 * most Linux disks. Erfana treats them as a conflict everywhere, so whoever
 * acts on the item in the way needs the name it really has on the disk.
 */
import { readdir } from 'fs/promises'

/** The real names in `folderPath` that conflict with `itemName`. A folder that cannot be read has none. */
export async function listNameConflicts(folderPath: string, itemName: string): Promise<string[]> {
  try {
    const wanted = itemName.toLowerCase()
    return (await readdir(folderPath)).filter((entry) => entry.toLowerCase() === wanted)
  } catch {
    return []
  }
}

/**
 * The one item a Replace may delete: the item with exactly this name, else the
 * only one that differs in letter case.
 *
 * @throws Error when several items differ only in letter case: the user agreed
 *   to lose one item, and nothing says which.
 */
export function pickReplaced(conflicts: readonly string[], itemName: string): string {
  if (conflicts.includes(itemName)) return itemName
  if (conflicts.length !== 1) {
    throw new Error(`Cannot replace "${itemName}" because several items have this name in different letter case`)
  }
  return conflicts[0]
}
