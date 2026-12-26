// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Linux's process table, read from `/proc` – no program is started, so there
 * is nothing to find on PATH, to time out or to parse from a terminal layout.
 *
 * Every function takes the root folder, so tests run on a made-up one.
 */
import { readFile, readdir, readlink } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

/** `/proc` counts time in ticks of 1/100 s for programs, on every Linux architecture (`USER_HZ`). */
export const TICKS_PER_SECOND = 100

export interface ProcEntry {
  pid: number
  ppid: number
  /** The arguments as the program was started with them. Empty for a kernel thread. */
  args: string[]
  /** Start time in ticks since boot. */
  startTicks: number
}

/** Every process that can be read. One that ends meanwhile is left out. Rejects when the table itself cannot be read. */
export async function readProcTable(root = '/proc'): Promise<ProcEntry[]> {
  const pids = (await readdir(root)).filter((name) => /^\d+$/.test(name))
  const entries = await Promise.all(pids.map((pid) => readProcEntry(Number(pid), root)))
  return entries.filter((entry): entry is ProcEntry => entry !== null)
}

/** One process, or null when it cannot be read or is gone. */
export async function readProcEntry(pid: number, root = '/proc'): Promise<ProcEntry | null> {
  try {
    const dir = join(root, String(pid))
    const [stat, cmdline] = await Promise.all([readFile(join(dir, 'stat'), 'utf8'), readFile(join(dir, 'cmdline'), 'utf8')])
    // The name (field 2) stands in brackets and may hold spaces and brackets itself: count from the last one.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    const ppid = Number(fields[1])
    const startTicks = Number(fields[19])
    if (!Number.isInteger(ppid) || !Number.isFinite(startTicks)) return null
    return { pid, ppid, startTicks, args: cmdline.split('\0').filter((arg) => arg !== '') }
  } catch {
    return null
  }
}

/** When this machine started, in epoch ms, or undefined. */
export async function readBootTimeMs(root = '/proc'): Promise<number | undefined> {
  try {
    const match = /^btime (\d+)$/m.exec(await readFile(join(root, 'stat'), 'utf8'))
    return match ? Number(match[1]) * 1000 : undefined
  } catch {
    return undefined
  }
}

/** The folder process `pid` works in now, or undefined (it ended, belongs to someone else, or its folder is gone). */
export async function procCwd(pid: number, root = '/proc'): Promise<string | undefined> {
  try {
    const cwd = await readlink(join(root, String(pid), 'cwd'))
    return isAbsolute(cwd) && !cwd.endsWith(' (deleted)') ? cwd : undefined
  } catch {
    return undefined
  }
}

/** Every process below `rootPid`, nearest first, without `rootPid` itself. */
export function descendantsOf(rows: readonly ProcEntry[], rootPid: number): ProcEntry[] {
  const found: ProcEntry[] = []
  const seen = new Set([rootPid])
  const queue = [rootPid]
  for (let parent = queue.shift(); parent !== undefined; parent = queue.shift()) {
    for (const row of rows) {
      if (row.ppid !== parent || seen.has(row.pid)) continue
      seen.add(row.pid)
      found.push(row)
      queue.push(row.pid)
    }
  }
  return found
}
