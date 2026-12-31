// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The process list without PowerShell (#698), and when PowerShell still runs. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))

import { logger } from '../LoggingService'
import { nativeQuery, sharedNativeProcessSnapshot } from './nativeProcessList'
import { ProcessSnapshot, sharedProcessSnapshot, type ProcessSnapshotReading } from './processSnapshot'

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
    await expect(nativeQuery(load, async () => FROM_POWERSHELL)(vi.fn(), () => 0)).resolves.toBe(FROM_POWERSHELL)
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
