// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The process list without PowerShell (#698), and when PowerShell still runs. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))

import { logger } from '../LoggingService'
import { cutReusedParents, nativeQuery, sharedNativeProcessSnapshot } from './nativeProcessList'
import { ProcessSnapshot, sharedProcessSnapshot, type ProcessSnapshotReading, type WinProcRow } from './processSnapshot'
import { TerminalForegroundReader } from '../terminalForegroundRead'

const FROM_POWERSHELL: ProcessSnapshotReading = { rows: [{ pid: 9, ppid: 1, name: 'cmd.exe', commandLine: 'cmd' }], takenAtMs: 1 }

describe('nativeQuery', () => {
  it('reads the addon and starts no program', async () => {
    const exec = vi.fn()
    const fallback = vi.fn()
    const snapshot = new ProcessSnapshot(exec, () => 42, nativeQuery(() => () => [{ pid: 7, ppid: 3, name: 'bash.exe' }], fallback))
    await expect(snapshot.readFresh()).resolves.toEqual({ rows: [{ pid: 7, ppid: 3, name: 'bash.exe', commandLine: '' }], takenAtMs: 42 })
    expect(exec).not.toHaveBeenCalled()
    expect(fallback).not.toHaveBeenCalled()
  })

  it.each([
    ['the addon has no list', () => null],
    ['the addon does not load', () => { throw new Error('no addon') }],
    ['the list cannot be read', () => () => { throw new Error('Cannot list processes, error code: 5') }]
  ])('uses PowerShell when %s', async (_name, load) => {
    await expect(nativeQuery(load, async () => FROM_POWERSHELL)(vi.fn(), () => 0)).resolves.toEqual(FROM_POWERSHELL)
  })

  it('warns once, not at every read, about an addon without the list', async () => {
    vi.mocked(logger.warn).mockClear()
    const query = nativeQuery(() => null, async () => FROM_POWERSHELL)
    await query(vi.fn(), () => 0)
    await query(vi.fn(), () => 0)
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no listProcesses'))
  })

  it('never shares a snapshot with the reader that needs command lines', () => {
    expect(sharedNativeProcessSnapshot()).toBe(sharedNativeProcessSnapshot())
    expect(sharedNativeProcessSnapshot()).not.toBe(sharedProcessSnapshot())
  })
})

describe('a parent pid that Windows has given to a new process', () => {
  // Read on a Windows test machine: the shell got pid 2020, once the session starter's. This user may not open csrss and winlogon.
  const at = (time: string): number => Date.parse(`2026-12-31T${time}Z`)
  const SHELL = 2020
  const LIST = [
    { pid: SHELL, ppid: 3484, name: 'bash.exe', startMs: at('17:54:42.220') },
    { pid: 3388, ppid: SHELL, name: 'bash.exe', startMs: at('17:54:47.281') },
    { pid: 2028, ppid: SHELL, name: 'csrss.exe' },
    { pid: 1908, ppid: SHELL, name: 'winlogon.exe' }
  ]
  const NODE = { pid: 4068, ppid: 3388, name: 'node.exe', startMs: at('17:54:47.900') }
  const fromPowershell = (rows: { pid: number; ppid: number; name: string; startMs?: number }[]): WinProcRow[] =>
    // PowerShell reads the start of every process, also of the system's.
    rows.map((row) => ({ ...row, startMs: row.startMs ?? at('17:43:29.558'), commandLine: '' }))

  describe.each([
    ['the addon', (rows: typeof LIST) => nativeQuery(() => () => rows)],
    ['PowerShell', (rows: typeof LIST) => nativeQuery(() => null, async () => ({ rows: fromPowershell(rows), takenAtMs: 0 }))]
  ])('in the list from %s', (_name, query) => {
    const reader = (rows: typeof LIST): TerminalForegroundReader =>
      new TerminalForegroundReader(() => ({ ptyProcess: { process: 'bash.exe' }, pid: SHELL, shellNames: new Set(['bash']), spawnedAtMs: 0 }), {
        platform: () => 'win32',
        snapshot: () => new ProcessSnapshot(vi.fn(), Date.now, query(rows)),
        consoleList: async () => rows.filter((row) => /bash|node/.test(row.name)).map((row) => row.pid)
      })

    it('an empty shell reads as the shell, so a prompt is refused and Restart does not ask', async () => {
      await expect(reader(LIST).readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
      await expect(reader(LIST).activityNow('t')).resolves.toEqual({ busy: false, known: true })
    })

    it('an agent in that shell is still named', async () => {
      await expect(reader([...LIST, NODE]).readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
      await expect(reader([...LIST, NODE]).activityNow('t')).resolves.toEqual({ busy: true, known: true })
    })
  })

  const parent = { pid: 10, ppid: 1, name: 'pwsh.exe', commandLine: '', startMs: 50_000 }
  it.each([
    ['is kept when it started later', 50_001, 10],
    ['is kept when the clock was put back a little', 49_000, 10],
    ['is cut when it is older', 48_999, 0],
    ['is cut when its start cannot be read', undefined, 0]
  ])('a child %s', (_name, startMs, ppid) => {
    expect(cutReusedParents([parent, { pid: 11, ppid: 10, name: 'x.exe', commandLine: '', startMs }])[1].ppid).toBe(ppid)
  })

  it('keeps the link of our own children, which the console read must recognise', () => {
    const rows = [{ ...parent, pid: process.pid }, { pid: 11, ppid: process.pid, name: 'x.exe', commandLine: '', startMs: 1 }]
    expect(cutReusedParents(rows)).toEqual(rows)
  })

  it('keeps every link when the start of the parent is not known', () => {
    const rows = [{ ...parent, startMs: undefined }, { pid: 11, ppid: 10, name: 'x.exe', commandLine: '', startMs: 1 }]
    expect(cutReusedParents(rows)).toEqual(rows)
  })
})
