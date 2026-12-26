// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What an item consists of at one moment. A move to another disk records the
 * original and its copy, so that undoing it removes only what it made, and only
 * while the original is complete: other programs can change both meanwhile.
 */
import type { BigIntStats } from 'fs'
import { lstat, readdir, rmdir, unlink } from 'fs/promises'
import { dirname, join } from 'path'
import { errorCode, GONE_CODES } from './entryProbe'

/** Path below the item (`''` is the item itself) -> its state; a folder comes before what is in it. */
export type EntryRecord = ReadonlyMap<string, string>

const FOLDER = 'folder'

/** Not the inode: on FAT disks a rename can change it. */
const stateOf = (stats: BigIntStats): string =>
  stats.isDirectory() ? FOLDER : `${stats.mode}:${stats.size}:${stats.mtimeNs}`

const lookAt = (path: string): Promise<BigIntStats> => lstat(path, { bigint: true })

/** Records an item with everything in it. */
export async function recordEntry(rootPath: string): Promise<EntryRecord> {
  const record = new Map<string, string>()
  const visit = async (below: string): Promise<void> => {
    const path = join(rootPath, below)
    const state = stateOf(await lookAt(path))
    record.set(below, state)
    if (state !== FOLDER) return
    for (const name of await readdir(path)) await visit(join(below, name))
  }
  await visit('')
  return record
}

/** Whether every recorded entry is still there and nobody changed it. Entries that came later do not count. */
export async function isUnchanged(rootPath: string, record: EntryRecord): Promise<boolean> {
  try {
    for (const [below, state] of record) {
      if (stateOf(await lookAt(join(rootPath, below))) !== state) return false
    }
    return true
  } catch {
    return false
  }
}

/** Whether two records list the same entries in the same state. */
export const isSameRecord = (a: EntryRecord, b: EntryRecord): boolean =>
  a.size === b.size && [...a].every(([below, state]) => b.get(below) === state)

/**
 * Whether a copy holds every entry of its original. A disk that ignores letter
 * case keeps one file of `Readme.md` and `README.md`, and no error says so. Such
 * a disk can also write a letter with an accent in another form of Unicode.
 */
export function holdsAllOf(copy: EntryRecord, original: EntryRecord): boolean {
  const names = new Set([...copy.keys()].map((below) => below.normalize('NFC')))
  return copy.size >= original.size && [...original.keys()].every((below) => names.has(below.normalize('NFC')))
}

/** Whether every folder on the way to an entry is still a folder: a link in its place leads to files of others. */
async function hasOwnFolders(rootPath: string, below: string): Promise<boolean> {
  for (let folder = below; folder !== ''; ) {
    const parent = dirname(folder)
    folder = parent === '.' ? '' : parent
    if (stateOf(await lookAt(join(rootPath, folder))) !== FOLDER) return false
  }
  return true
}

/**
 * Deletes the recorded entries that nobody changed, one after the other. Files
 * of other programs stay, and so do the folders that hold them.
 *
 * Known rests: a change in the moment between the look at an entry and its
 * delete; a change of the same size that the time of the file does not show (FAT
 * disks count in steps of two seconds); and what a program writes later into a
 * file that it holds open.
 *
 * @param stopAtFirst - Stop when one entry stays, so that the rest stays complete
 * @returns `null` when no recorded entry is left, else why one is:
 *   the file system's code, `changed`, or `none`
 */
export async function removeRecorded(rootPath: string, record: EntryRecord, stopAtFirst = false): Promise<string | null> {
  let left: string | null = null
  for (const [below, state] of [...record].reverse()) {
    if (left !== null && stopAtFirst) break
    const path = join(rootPath, below)
    try {
      if (!(await hasOwnFolders(rootPath, below)) || stateOf(await lookAt(path)) !== state) left ??= 'changed'
      else if (state === FOLDER) await rmdir(path)
      else await unlink(path)
    } catch (error) {
      const code = errorCode(error)
      if (!code || !GONE_CODES.has(code)) left ??= code ?? 'none'
    }
  }
  return left
}
