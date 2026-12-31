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
 * It gives pid, parent pid and image name only. The Claude status detector
 * needs command lines and start times, so it stays on the PowerShell snapshot
 * (`processSnapshot.ts`) and the two never share one.
 */
import { createRequire } from 'module'
import { logger } from '../LoggingService'
import { defaultExecFile, ProcessSnapshot, windowsQuery, type SnapshotQuery, type WinProcRow } from './processSnapshot'

type NativeRow = { pid: number; ppid: number; name: string }
type ListProcesses = () => NativeRow[]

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
        return { rows: list().map(({ pid, ppid, name }): WinProcRow => ({ pid, ppid, name, commandLine: '' })), takenAtMs }
      }
      if (!warned) logger.warn('Process list: node-pty has no listProcesses (built without the patch?), PowerShell is used')
      warned = true
    } catch (error) {
      if (!warned) logger.warn('Process list: the native read failed, PowerShell is used', { error: error instanceof Error ? error.message : 'other' })
      warned = true
    }
    return fallback(exec, now)
  }
}

let shared: ProcessSnapshot | null = null

/** The process-wide native snapshot of the terminal foreground reader (created on first use). */
export function sharedNativeProcessSnapshot(): ProcessSnapshot {
  shared ??= new ProcessSnapshot(defaultExecFile, Date.now, nativeQuery())
  return shared
}
