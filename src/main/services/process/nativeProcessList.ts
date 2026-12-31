// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Windows process list without PowerShell (#698).
 *
 * A send waits at most 3 s for this list, and a slow PC needs longer than that
 * to start PowerShell; the read then fails and the prompt passes the guard.
 * Erfana's patch of node-pty (`patches/node-pty+1.1.0.patch`) adds
 * `listProcesses` to the addon the terminal already runs on: one Toolhelp
 * snapshot in this process, a few milliseconds long.
 *
 * It gives pid, parent pid, image name and, where this user may read it, the
 * start time. The Claude status detector needs command lines, so it stays on
 * the PowerShell snapshot (`processSnapshot.ts`) and the two never share one.
 */
import { createRequire } from 'module'
import { logger } from '../LoggingService'
import { defaultExecFile, ProcessSnapshot, windowsQuery, type SnapshotQuery, type WinProcRow } from './processSnapshot'

type NativeRow = { pid: number; ppid: number; name: string; startMs?: number }
type ListProcesses = () => NativeRow[]

/** How much older than its parent a child may look: a small correction of the clock while the terminal was open. */
const CLOCK_SLACK_MS = 1_000

/**
 * `rows` without the links to a parent that is not the real one. Windows keeps
 * the parent pid of a process after that parent has ended, and gives the pid to
 * a new process: a shell can so get `csrss` and `winlogon` as children (seen on
 * a test machine). It then read as several programs, so a prompt passed to an
 * empty shell. A real child is not older than its parent, unless the clock was
 * put back in between (docs/security.md). One without a start time normally
 * belongs to the system or to another user, or has just ended. Our own children
 * keep their link: we are running, so it is real. A cut link names pid 0.
 */
export function cutReusedParents(rows: readonly WinProcRow[]): WinProcRow[] {
  const starts = new Map(rows.map((row) => [row.pid, row.startMs]))
  return rows.map((row) => {
    const parentStartMs = starts.get(row.ppid)
    if (parentStartMs === undefined || row.ppid === process.pid) return row
    return row.startMs !== undefined && row.startMs >= parentStartMs - CLOCK_SLACK_MS ? row : { ...row, ppid: 0 }
  })
}

/** `listProcesses` of the installed node-pty addon, or null for one without Erfana's patch. Throws when no addon loads. */
function loadListProcesses(): ListProcesses | null {
  const { loadNativeModule } = createRequire(__filename)('node-pty/lib/utils') as {
    loadNativeModule: (name: string) => { module: { listProcesses?: ListProcesses } }
  }
  return loadNativeModule('conpty').module.listProcesses ?? null
}

/** The query over `load`, with `fallback` (PowerShell) when the addon has no list or cannot read it. */
export function nativeQuery(load: () => ListProcesses | null = loadListProcesses, fallback: SnapshotQuery = windowsQuery): SnapshotQuery {
  let warned = false
  return async (exec, now) => {
    try {
      const list = load()
      if (list !== null) {
        const takenAtMs = now()
        return { rows: cutReusedParents(list().map((row): WinProcRow => ({ ...row, commandLine: '' }))), takenAtMs }
      }
      if (!warned) logger.warn('Process list: node-pty has no listProcesses (built without the patch?), PowerShell is used')
      warned = true
    } catch (error) {
      if (!warned) logger.warn('Process list: the native read failed, PowerShell is used', { error: error instanceof Error ? error.message : 'other' })
      warned = true
    }
    const { rows, takenAtMs } = await fallback(exec, now)
    return { rows: cutReusedParents(rows), takenAtMs }
  }
}

let shared: ProcessSnapshot | null = null

/** The process-wide native snapshot of the terminal foreground reader (created on first use). */
export function sharedNativeProcessSnapshot(): ProcessSnapshot {
  shared ??= new ProcessSnapshot(defaultExecFile, Date.now, nativeQuery())
  return shared
}
