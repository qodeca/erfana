// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The real node-pty of this machine (#698), in both states it comes in:
 *
 * - **compiled** from Erfana's patched source (`build/Release`: a developer's
 *   Windows PC, the `terminal` part of the Windows checks, the packaged app):
 *   the list comes from the addon and no program starts;
 * - **not compiled** (the prebuilt addon in the other Windows parts, no Windows
 *   addon on macOS and Linux): PowerShell is asked instead.
 *
 * The state is read from the file only, so a compiled addon without the
 * function fails here.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// PowerShell never starts here: the call is counted, and fails.
const execFile = vi.hoisted(() => vi.fn((...args: unknown[]) => (args.at(-1) as (error: Error) => void)(new Error('no PowerShell in this test'))))
vi.mock('../LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('child_process', async () => ({ ...(await vi.importActual<object>('child_process')), execFile }))
vi.mock('./consoleProcessList', () => ({ readConsoleProcessList: vi.fn() }))

import { nativeQuery } from './nativeProcessList'
import type { ProcessSnapshotReading } from './processSnapshot'
import { TerminalForegroundReader } from '../terminalForegroundRead'

const WINDOWS = process.platform === 'win32'
const COMPILED = WINDOWS && existsSync(join(process.cwd(), 'node_modules', 'node-pty', 'build', 'Release', 'conpty.node'))
const FROM_POWERSHELL: ProcessSnapshotReading = { rows: [{ pid: process.pid, ppid: process.ppid, name: 'from-powershell.exe', commandLine: '' }], takenAtMs: 1 }

describe(`the installed node-pty (${COMPILED ? 'compiled from the patch' : 'not compiled'})`, () => {
  beforeEach(() => {
    execFile.mockClear()
  })

  it('finds this process under its parent, in the addon when compiled and else through the fallback', async () => {
    const fallback = vi.fn(async () => FROM_POWERSHELL)
    const { rows } = await nativeQuery(undefined, fallback)(vi.fn(), Date.now)
    expect(fallback).toHaveBeenCalledTimes(COMPILED ? 0 : 1)
    const own = rows.find((row) => row.pid === process.pid)
    expect(own).toMatchObject({ ppid: process.ppid, name: expect.stringMatching(/\.exe$/i) })
    expect(own?.name === 'from-powershell.exe').toBe(!COMPILED)
    // The start time tells a real child from one that only names a reused pid.
    if (COMPILED) expect(Math.abs((own?.startMs ?? 0) - performance.timeOrigin)).toBeLessThan(60_000)
  })

  it('gives the terminal reader its answer: no PowerShell when compiled, and "cannot tell" when PowerShell fails', async () => {
    const reader = new TerminalForegroundReader(() => ({ ptyProcess: { process: 'pwsh.exe' }, pid: process.pid, shellNames: new Set(['pwsh']), spawnedAtMs: 0 }), { platform: () => 'win32' })
    await expect(reader.activityNow('t')).resolves.toMatchObject({ known: COMPILED })
    // Off Windows there is no PowerShell path to try.
    expect(execFile).toHaveBeenCalledTimes(WINDOWS && !COMPILED ? 1 : 0)
  })
})
