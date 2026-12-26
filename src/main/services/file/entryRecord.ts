// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What an item consists of at one moment. A move to another disk records the
 * original and its copy, so that undoing it removes only what it made, and only
 * while the original is complete: other programs can change both meanwhile.
 */
import type { BigIntStats } from 'fs'
import { lstat, readdir, rmdir, unlink } from 'fs/promises'
import { join } from 'path'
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

/**
 * Removes the recorded entries that nobody changed. Files of other programs
 * stay, and so do the folders that hold them.
 *
 * @returns `null` when nothing of the copy is left, else why something is:
 *   the file system's code, `changed`, or `none`
 */
export async function removeRecorded(copyPath: string, record: EntryRecord): Promise<string | null> {
  let left: string | null = null
  for (const [below, state] of [...record].reverse()) {
    const path = join(copyPath, below)
    try {
      if (stateOf(await lookAt(path)) !== state) left ??= 'changed'
      else if (state === FOLDER) await rmdir(path)
      else await unlink(path)
    } catch (error) {
      const code = errorCode(error)
      if (!code || !GONE_CODES.has(code)) left ??= code ?? 'none'
    }
  }
  return left
}
