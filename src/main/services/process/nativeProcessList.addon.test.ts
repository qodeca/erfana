// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The compiled node-pty addon of this machine (#698, #723). Runs where Erfana's
 * patch was compiled: `build/Release` exists on a developer's Windows PC and in
 * the `terminal` part of the Windows checks; the other parts load node-pty's
 * prebuilt addon, which has no patch. The gate asks for the file only, so a
 * compiled addon without the function fails here.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const execFile = vi.hoisted(() => vi.fn())
vi.mock('../LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('child_process', async () => ({ ...(await vi.importActual<object>('child_process')), execFile }))
vi.mock('./consoleProcessList', () => ({ readConsoleProcessList: vi.fn() }))

import { nativeQuery } from './nativeProcessList'
import { TerminalForegroundReader } from '../terminalForegroundRead'

const COMPILED = join(process.cwd(), 'node_modules', 'node-pty', 'build', 'Release', 'conpty.node')

describe.runIf(process.platform === 'win32' && existsSync(COMPILED))('the compiled addon', () => {
  it('lists this process under its parent, by image name', async () => {
    const fallback = vi.fn()
    const { rows } = await nativeQuery(undefined, fallback)(vi.fn(), Date.now)
    expect(fallback).not.toHaveBeenCalled()
    expect(rows.find((row) => row.pid === process.pid)).toMatchObject({ ppid: process.ppid, name: expect.stringMatching(/\.exe$/i) })
  })

  it('is what the terminal reader uses by default: no PowerShell starts', async () => {
    const reader = new TerminalForegroundReader(() => ({ ptyProcess: { process: 'pwsh.exe' }, pid: process.pid, shellNames: new Set(['pwsh']), spawnedAtMs: 0 }))
    await expect(reader.activityNow('t')).resolves.toMatchObject({ known: true })
    expect(execFile).not.toHaveBeenCalled()
  })
})
