// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The launcher check of macOS and Linux (#530 N2, SEC-4): a launcher script
 * that does not `exec` keeps a shell as the foreground group's leader, so
 * node-pty names the shell while the agent runs. Reproduced on macOS with a
 * real PTY: `#!/bin/sh` then `node agent.cjs` reads `bash`, and the guard
 * refused it as a bare shell (`.local/issue-530/n2-root-cause.md`).
 */
import { describe, expect, it, vi } from 'vitest'
import type { ProcessSnapshot, ProcessSnapshotReading, WinProcRow } from './process/processSnapshot'
import { SEND_LOOKUP_TIMEOUT_MS, START_UP_WINDOW_MS, TerminalForegroundReader, type ForegroundTerminal } from './terminalForegroundRead'
import { launchedProgram } from './terminalProcessTree'

vi.mock('./LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))

const NOW = 100_000
const SHELL_PID = 2000
const ZSH = new Set(['zsh'])

/** The terminal's zsh (2000) and, in group 3000, a launcher `bash` (3000) running `node` (3001). */
const LAUNCHER: WinProcRow[] = [
  { pid: SHELL_PID, ppid: 1, pgid: SHELL_PID, tpgid: 3000, name: '/bin/zsh', commandLine: '' },
  { pid: 3000, ppid: SHELL_PID, pgid: 3000, tpgid: 3000, name: '/bin/bash', commandLine: '' },
  { pid: 3001, ppid: 3000, pgid: 3000, tpgid: 3000, name: '/Users/me/.nvm/versions/node/v24/bin/node', commandLine: '' },
  // The agent's own tool shell: below the program, never looked at
  { pid: 3002, ppid: 3001, pgid: 3000, tpgid: 3000, name: 'bash', commandLine: '' }
]

function terminal(over: Partial<ForegroundTerminal> = {}): ForegroundTerminal {
  return { ptyProcess: { process: 'bash' }, pid: SHELL_PID, shellNames: ZSH, spawnedAtMs: NOW - START_UP_WINDOW_MS, inputSeen: true, ...over }
}

function ps(rows: readonly WinProcRow[] | null, next?: () => Promise<ProcessSnapshotReading>) {
  const read = vi.fn(next ?? (async () => ({ rows: rows ?? [], takenAtMs: NOW })))
  return { snapshot: { latest: () => (rows === null ? null : { rows, takenAtMs: NOW }), read } as unknown as ProcessSnapshot, read }
}

function reader(t: ForegroundTerminal, snapshot: ProcessSnapshot, platform: NodeJS.Platform = 'darwin') {
  return new TerminalForegroundReader((id) => (id === 't' ? t : undefined), { platform: () => platform, now: () => NOW, posixSnapshot: () => snapshot })
}

describe('launchedProgram', () => {
  it('names the program a launcher shell runs in the foreground group', () => {
    expect(launchedProgram(LAUNCHER, terminal())).toBe('/Users/me/.nvm/versions/node/v24/bin/node')
  })

  it('stays out when the terminal\'s own shell is the foreground group (a bare prompt or an rc helper)', () => {
    const bare = LAUNCHER.map((row) => ({ ...row, tpgid: SHELL_PID }))
    expect(launchedProgram(bare, terminal())).toBeNull()
  })

  it('reads a bare nested shell the user typed as nothing launched', () => {
    const nested: WinProcRow[] = [
      { pid: SHELL_PID, ppid: 1, pgid: SHELL_PID, tpgid: 3000, name: 'zsh', commandLine: '' },
      { pid: 3000, ppid: SHELL_PID, pgid: 3000, tpgid: 3000, name: 'bash', commandLine: '' }
    ]
    expect(launchedProgram(nested, terminal())).toBeNull()
  })

  it('stays out when the walk ends at the group leader itself (fails closed on a misread leader name)', () => {
    // Linux `ps args` cuts argv[0] at a space: a bare `/opt/my shells/bash` reads `/opt/my`.
    const leaderOnly: WinProcRow[] = [
      { pid: SHELL_PID, ppid: 1, pgid: SHELL_PID, tpgid: 3000, name: 'zsh', commandLine: '' },
      { pid: 3000, ppid: SHELL_PID, pgid: 3000, tpgid: 3000, name: '/opt/my', commandLine: '/opt/my shells/bash' }
    ]
    expect(launchedProgram(leaderOnly, terminal())).toBeNull()
  })

  it('stays out when the walk is ambiguous, the shell is missing, or it has no foreground group', () => {
    const twoKids = [...LAUNCHER, { pid: 3005, ppid: 3000, pgid: 3000, tpgid: 3000, name: 'python3', commandLine: '' }]
    expect(launchedProgram(twoKids, terminal())).toBeNull()
    expect(launchedProgram(LAUNCHER.slice(1), terminal())).toBeNull()
    expect(launchedProgram(LAUNCHER.map((row) => ({ ...row, tpgid: -1 })), terminal())).toBeNull()
    expect(launchedProgram(LAUNCHER, terminal({ pid: undefined }))).toBeNull()
  })
})

describe('TerminalForegroundReader with a launcher in front (macOS and Linux)', () => {
  it('reads the launched program at send, from a new ps snapshot', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      const { snapshot, read } = ps(LAUNCHER)
      await expect(reader(terminal(), snapshot, platform).readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
      expect(read).toHaveBeenCalledWith(0)
    }
  })

  it('reads the launched program for display from a young snapshot, and the plain read (starting one) without one', () => {
    expect(reader(terminal(), ps(LAUNCHER).snapshot).read('t')).toEqual({ kind: 'program', name: 'node' })
    const none = ps(null)
    expect(reader(terminal(), none.snapshot).read('t')).toEqual({ kind: 'program', name: 'bash' })
    expect(none.read).toHaveBeenCalledOnce()
  })

  it('keeps the plain read for display when the started ps snapshot fails', async () => {
    const failed = ps(null, async () => Promise.reject(new Error('ENOENT')))
    expect(reader(terminal(), failed.snapshot).read('t')).toEqual({ kind: 'program', name: 'bash' })
    await vi.waitFor(() => expect(failed.read).toHaveBeenCalledOnce())
    const other = ps(null, async () => Promise.reject('gone'))
    expect(reader(terminal(), other.snapshot).read('t')).toEqual({ kind: 'program', name: 'bash' })
    await vi.waitFor(() => expect(other.read).toHaveBeenCalledOnce())
  })

  it('keeps the start-up window: an rc-started program still reads as the shell, and ps is not asked', async () => {
    const { snapshot, read } = ps(LAUNCHER)
    const starting = terminal({ inputSeen: false, spawnedAtMs: NOW - 1 })
    await expect(reader(starting, snapshot).readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'zsh' })
    expect(read).not.toHaveBeenCalled()
    expect(reader(starting, snapshot).startingUpFor('t')).toBe(true)
    expect(reader(terminal(), snapshot).startingUpFor('t')).toBe(false)
  })

  it('reads a bare nested shell as that shell', async () => {
    const nested: WinProcRow[] = [
      { pid: SHELL_PID, ppid: 1, pgid: SHELL_PID, tpgid: 3000, name: 'zsh', commandLine: '' },
      { pid: 3000, ppid: SHELL_PID, pgid: 3000, tpgid: 3000, name: 'bash', commandLine: '' }
    ]
    await expect(reader(terminal(), ps(nested).snapshot).readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'bash' })
  })

  it('keeps the plain shell read at send when ps misnames a childless leader whose path holds a space', async () => {
    const spaced: WinProcRow[] = [
      { pid: SHELL_PID, ppid: 1, pgid: SHELL_PID, tpgid: 3000, name: 'zsh', commandLine: '' },
      { pid: 3000, ppid: SHELL_PID, pgid: 3000, tpgid: 3000, name: '/opt/my', commandLine: '/opt/my shells/bash' }
    ]
    const t = terminal({ ptyProcess: { process: '/opt/my shells/bash' } })
    await expect(reader(t, ps(spaced).snapshot, 'linux').readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'bash' })
  })

  it('never asks ps when a program names the foreground, nor for the terminal\'s bare shell at display without a snapshot', async () => {
    const { snapshot, read } = ps(LAUNCHER)
    await expect(reader(terminal({ ptyProcess: { process: 'node' } }), snapshot).readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
    expect(read).not.toHaveBeenCalled()
  })

  it('falls back to the plain read when ps fails or times out', async () => {
    const failed = ps(null, async () => Promise.reject(new Error('ENOENT')))
    await expect(reader(terminal(), failed.snapshot).readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'bash' })
    vi.useFakeTimers()
    try {
      const hung = ps(null, () => new Promise<ProcessSnapshotReading>(() => undefined))
      const pending = reader(terminal(), hung.snapshot).readAtSend('t')
      await vi.advanceTimersByTimeAsync(SEND_LOOKUP_TIMEOUT_MS)
      await expect(pending).resolves.toEqual({ kind: 'program', name: 'bash' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('answers null when the terminal closed while ps ran', async () => {
    let open = true
    const t = terminal()
    const snapshot = { latest: () => null, read: async () => { open = false; return { rows: LAUNCHER, takenAtMs: NOW } } } as unknown as ProcessSnapshot
    const r = new TerminalForegroundReader((id) => (open && id === 't' ? t : undefined), { platform: () => 'linux', now: () => NOW, posixSnapshot: () => snapshot })
    await expect(r.readAtSend('t')).resolves.toBeNull()
  })
})
