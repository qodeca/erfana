// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What a copy made by Erfana consists of, so that undoing it removes that and
 * nothing else: once the copy has its final name, other programs can add files
 * to it or change them.
 */
import type { BigIntStats } from 'fs'
import { lstat, readdir, rmdir, unlink } from 'fs/promises'
import { join } from 'path'
import { errorCode, GONE_CODES } from './entryProbe'

/** Path below the copy (`''` is the copy itself) -> its state; a folder comes before what is in it. */
export type CopyRecord = ReadonlyMap<string, string>

const FOLDER = 'folder'

/** Not the inode: on FAT disks a rename can change it. */
const stateOf = (stats: BigIntStats): string =>
  stats.isDirectory() ? FOLDER : `${stats.mode}:${stats.size}:${stats.mtimeNs}`

const lookAt = (path: string): Promise<BigIntStats> => lstat(path, { bigint: true })

/** Lists a copy while it still has its hidden name, when nobody else knows it. */
export async function recordCopy(copyPath: string): Promise<CopyRecord> {
  const record = new Map<string, string>()
  const visit = async (below: string): Promise<void> => {
    const path = join(copyPath, below)
    const state = stateOf(await lookAt(path))
    record.set(below, state)
    if (state !== FOLDER) return
    for (const name of await readdir(path)) await visit(join(below, name))
  }
  await visit('')
  return record
}

/**
 * Removes the recorded entries that nobody changed. Files of other programs
 * stay, and so do the folders that hold them.
 *
 * @returns `null` when nothing of the copy is left, else why something is:
 *   the file system's code, `changed`, or `none`
 */
export async function removeRecorded(copyPath: string, record: CopyRecord): Promise<string | null> {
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
