// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Git Bash on Windows (#723) and the restart prompt's look at the process list
 * (#382). The trees are the ones measured with Git for Windows on 2026-12-31:
 * a program Git Bash starts names a parent that has already ended.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ProcessSnapshot, WinProcRow } from './process/processSnapshot'
import { DISPLAY_MAX_AGE_MS, SEND_LOOKUP_TIMEOUT_MS, START_UP_WINDOW_MS, TerminalForegroundReader, type ForegroundTerminal } from './terminalForegroundRead'

vi.mock('./LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('./process/consoleProcessList', () => ({ readConsoleProcessList: vi.fn() }))

const NOW = 100_000
const ROOT = 2000
const GONE = 9999
const row = (pid: number, ppid: number, name: string): WinProcRow => ({ pid, ppid, name, commandLine: '' })

/** Git Bash idle: the launcher, the shell it starts, and the interactive shell. */
const GIT_BASH = [row(ROOT, 1, 'bash.exe'), row(2001, ROOT, 'bash.exe'), row(2002, 2001, 'bash.exe')]
const TEE = row(3000, GONE, 'tee.exe')
const NPM_AGENT = [row(3100, GONE, 'sh.exe'), row(3101, 3100, 'node.exe')]
const NESTED_BASH = row(3200, GONE, 'bash.exe')
const PWSH = [row(ROOT, 1, 'pwsh.exe'), row(2001, ROOT, 'conhost.exe')]

function setup(rows: readonly WinProcRow[], options: { members?: readonly number[] | Error; over?: Partial<ForegroundTerminal>; readFresh?: () => Promise<unknown>; consoleList?: () => Promise<readonly number[]>; now?: () => number } = {}) {
  const terminal: ForegroundTerminal = {
    ptyProcess: { process: 'bash.exe' },
    pid: ROOT,
    shellNames: new Set([rows[0].name.replace('.exe', '')]),
    spawnedAtMs: NOW - START_UP_WINDOW_MS,
    ...options.over
  }
  const { members } = options
  const consoleList = vi.fn(options.consoleList ?? (async () => {
    if (members instanceof Error) throw members
    return members ?? rows.map((r) => r.pid)
  }))
  const reading = { rows, takenAtMs: NOW }
  const snapshot = { latest: () => reading, read: async () => reading, readFresh: options.readFresh ?? (async () => reading) } as unknown as ProcessSnapshot
  const reader = new TerminalForegroundReader((id) => (id === 't' ? terminal : undefined), {
    platform: () => 'win32',
    now: options.now ?? (() => NOW),
    snapshot: () => snapshot,
    consoleList
  })
  return { reader, consoleList }
}

describe('a send to a Git Bash terminal (#723)', () => {
  it.each([
    ['tee', [...GIT_BASH, TEE], 'tee'],
    ['an agent behind an npm sh start script', [...GIT_BASH, ...NPM_AGENT], 'node'],
    ['tee in a nested bash', [...GIT_BASH, NESTED_BASH, TEE], 'tee'],
    ['node started directly, whose parent lives', [...GIT_BASH, row(3300, 2002, 'bash.exe'), row(3301, 3300, 'node.exe')], 'node']
  ])('reaches %s', async (_name, rows, name) => {
    await expect(setup(rows).reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name })
  })

  it.each([
    ['bare', GIT_BASH],
    ['with a bare nested bash', [...GIT_BASH, NESTED_BASH]]
  ])('still reads the prompt %s as the shell, so it is refused', async (_name, rows) => {
    await expect(setup(rows).reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
  })

  it('never takes a program of another terminal for its own', async () => {
    const { reader } = setup([...GIT_BASH, TEE], { members: GIT_BASH.map((r) => r.pid) })
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
  })

  it('finds the program when an unrelated process now has its parent\'s pid', async () => {
    const rows = [...GIT_BASH, TEE, row(GONE, 1, 'notepad.exe')]
    await expect(setup(rows, { members: [...GIT_BASH.map((r) => r.pid), TEE.pid] }).reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'tee' })
  })

  it('names the agent on the first look while a tool it started runs on the same console', async () => {
    const rows = [...GIT_BASH, ...NPM_AGENT, row(3102, 3101, 'git.exe')]
    await expect(setup(rows).reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
  })

  it('ignores our own console reader', async () => {
    const rows = [...GIT_BASH, row(4000, process.pid, 'Erfana.exe')]
    await expect(setup(rows).reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
  })

  it('takes one background job at an empty prompt for the program in front (owner decision 2026-12-31, docs/security.md)', async () => {
    // Windows shows no difference between `server` and `server &`.
    await expect(setup([...GIT_BASH, row(3000, GONE, 'server.exe')]).reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'server' })
  })

  it('reads unknown when several programs were started', async () => {
    await expect(setup([...GIT_BASH, TEE, row(3001, GONE, 'sleep.exe')]).reader.readAtSend('t')).resolves.toEqual({ kind: 'unknown', fresh: true })
  })

  it('keeps the plain read, the shell, when the console cannot be read', async () => {
    await expect(setup([...GIT_BASH, TEE], { members: new Error('AttachConsole failed') }).reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
  })

  it.each([
    ['a quick', 0],
    ['a slow', SEND_LOOKUP_TIMEOUT_MS - 200]
  ])('keeps the plain read after %s snapshot when the console never answers, within one time limit', async (_name, snapshotMs) => {
    vi.useFakeTimers({ now: NOW })
    try {
      const readFresh = () => new Promise((resolve) => setTimeout(() => resolve({ rows: GIT_BASH, takenAtMs: NOW }), snapshotMs))
      const { reader } = setup(GIT_BASH, { readFresh, consoleList: () => new Promise(() => {}), now: Date.now })
      const pending = reader.readAtSend('t')
      await vi.advanceTimersByTimeAsync(SEND_LOOKUP_TIMEOUT_MS)
      // The shell, so the prompt is refused; `unknown` would let it pass.
      await expect(Promise.race([pending, Promise.resolve('still waiting')])).resolves.toEqual({ kind: 'shell', name: 'bash' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('still names the agent while its own tools run on the console, so Enter follows the paste', async () => {
    // Measured: an npm agent that runs `bash -c 'sleep | cat'` without a hidden window.
    let rows = [...GIT_BASH, ...NPM_AGENT]
    const { reader } = setup(rows, { readFresh: async () => ({ rows, takenAtMs: NOW }), consoleList: async () => rows.map((r) => r.pid) })
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
    rows = [...rows, row(3400, GONE, 'sleep.exe'), row(3401, GONE, 'cat.exe')]
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
    // The agent has ended: what it left behind is not the agent.
    rows = rows.filter((r) => !NPM_AGENT.includes(r))
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'unknown', fresh: true })
  })

  it('reads the shell when only a console host has lost its parent', async () => {
    const { reader, consoleList } = setup([...GIT_BASH, row(3500, GONE, 'conhost.exe')])
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
    expect(consoleList).toHaveBeenCalledWith(ROOT)
  })

  it('does not read the console when the tree already shows the program', async () => {
    const { reader, consoleList } = setup([...GIT_BASH, row(3000, 2002, 'node.exe')])
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
    expect(consoleList).not.toHaveBeenCalled()
  })

  it('does not start a console read that has no time left', async () => {
    let now = NOW
    const { reader, consoleList } = setup(GIT_BASH, { now: () => now, readFresh: async () => { now += SEND_LOOKUP_TIMEOUT_MS - 1; return { rows: GIT_BASH, takenAtMs: NOW } } })
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'bash' })
    expect(consoleList).not.toHaveBeenCalled()
  })

  it('does not read the console for PowerShell', async () => {
    const { reader, consoleList } = setup(PWSH)
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'shell', name: 'pwsh' })
    expect(consoleList).not.toHaveBeenCalled()
  })
})

describe('the display of a Git Bash terminal', () => {
  it('is unknown until the console was read once, then names the program', async () => {
    const { reader, consoleList } = setup([...GIT_BASH, TEE])
    expect(reader.read('t')).toEqual({ kind: 'unknown', fresh: false })
    expect(reader.read('t')).toEqual({ kind: 'unknown', fresh: false })
    await vi.waitFor(() => expect(reader.read('t')).toEqual({ kind: 'program', name: 'tee' }))
    expect(consoleList).toHaveBeenCalledTimes(1)
  })

  it('lets a send know the agent it showed alone, when a tool of the agent runs at the send', async () => {
    let rows = [...GIT_BASH, ...NPM_AGENT]
    const { reader } = setup(rows, { readFresh: async () => ({ rows, takenAtMs: NOW }), consoleList: async () => rows.map((r) => r.pid) })
    reader.read('t')
    await vi.waitFor(() => expect(reader.read('t')).toEqual({ kind: 'program', name: 'node' }))
    rows = [...rows, row(3400, GONE, 'sleep.exe')]
    await expect(reader.readAtSend('t')).resolves.toEqual({ kind: 'program', name: 'node' })
  })

  it('reads the console again once the reading is too old', async () => {
    let now = NOW
    const { reader, consoleList } = setup([...GIT_BASH, TEE], { now: () => now })
    reader.read('t')
    await vi.waitFor(() => expect(reader.read('t')).toEqual({ kind: 'program', name: 'tee' }))
    now += DISPLAY_MAX_AGE_MS
    expect(reader.read('t')).toEqual({ kind: 'unknown', fresh: false })
    expect(consoleList).toHaveBeenCalledTimes(2)
  })

  it('shows the shell when the console cannot be read, and tries again later', async () => {
    let now = NOW
    const answers = [Promise.reject(new Error('AttachConsole failed')), Promise.resolve([...GIT_BASH, TEE].map((r) => r.pid))]
    const { reader } = setup([...GIT_BASH, TEE], { now: () => now, consoleList: () => answers.shift()! })
    reader.read('t')
    await vi.waitFor(() => expect(reader.read('t')).toEqual({ kind: 'shell', name: 'bash' }))
    now += DISPLAY_MAX_AGE_MS
    reader.read('t')
    await vi.waitFor(() => expect(reader.read('t')).toEqual({ kind: 'program', name: 'tee' }))
  })
})

describe('activityNow, for the restart prompt (#382)', () => {
  it.each([
    ['a silent program in PowerShell', [...PWSH, row(3000, ROOT, 'ping.exe')]],
    ['a program in a nested cmd', [...PWSH, row(3000, ROOT, 'cmd.exe'), row(3001, 3000, 'ping.exe')]],
    ['two programs', [...PWSH, row(3000, ROOT, 'node.exe'), row(3001, ROOT, 'ping.exe')]],
    ['a program in Git Bash', [...GIT_BASH, TEE]],
    ['a background job in Git Bash next to another program', [...GIT_BASH, TEE, row(3001, GONE, 'sleep.exe')]]
  ])('is busy with %s', async (_name, rows) => {
    await expect(setup(rows).reader.activityNow('t')).resolves.toEqual({ busy: true, known: true })
  })

  it.each([
    ['PowerShell', PWSH],
    ['cmd', [row(ROOT, 1, 'cmd.exe')]],
    ['Git Bash', GIT_BASH]
  ])('is not busy with an idle %s', async (_name, rows) => {
    await expect(setup(rows).reader.activityNow('t')).resolves.toEqual({ busy: false, known: true })
  })

  it('is not busy while a profile helper runs at start-up', async () => {
    const { reader } = setup([...PWSH, row(3000, ROOT, 'oh-my-posh.exe')], { over: { spawnedAtMs: NOW - 50 } })
    await expect(reader.activityNow('t')).resolves.toEqual({ busy: false, known: true })
  })

  it('cannot tell when the look fails or finds no shell', async () => {
    await expect(setup(PWSH, { readFresh: () => Promise.reject(new Error('no')) }).reader.activityNow('t')).resolves.toEqual({ busy: false, known: false })
    await expect(setup(PWSH, { over: { pid: 77 } }).reader.activityNow('t')).resolves.toEqual({ busy: false, known: false })
  })

  it('cannot tell when the console cannot be read, unless the tree already shows a program', async () => {
    const members = new Error('AttachConsole failed')
    await expect(setup(GIT_BASH, { members }).reader.activityNow('t')).resolves.toEqual({ busy: false, known: false })
    await expect(setup([...GIT_BASH, row(3000, 2002, 'node.exe')], { members }).reader.activityNow('t')).resolves.toEqual({ busy: true, known: true })
  })

  it('cannot tell when the look takes too long, and does not wait for it', async () => {
    vi.useFakeTimers()
    try {
      const pending = setup(PWSH, { readFresh: () => new Promise(() => {}) }).reader.activityNow('t')
      await vi.advanceTimersByTimeAsync(SEND_LOOKUP_TIMEOUT_MS)
      await expect(pending).resolves.toEqual({ busy: false, known: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('is null when the terminal closes during the look, also when the look fails', async () => {
    for (const outcome of [async () => ({ rows: PWSH, takenAtMs: NOW }), () => Promise.reject(new Error('no'))]) {
      let open = true
      const terminal: ForegroundTerminal = { ptyProcess: { process: 'pwsh.exe' }, pid: ROOT, shellNames: new Set(['pwsh']), spawnedAtMs: 0 }
      const readFresh = () => { open = false; return outcome() }
      const reader = new TerminalForegroundReader(() => (open ? terminal : undefined), { platform: () => 'win32', now: () => NOW, snapshot: () => ({ readFresh }) as unknown as ProcessSnapshot })
      await expect(reader.activityNow('t')).resolves.toBeNull()
    }
  })

  it('is null for an unknown terminal', async () => {
    await expect(setup(PWSH).reader.activityNow('x')).resolves.toBeNull()
  })
})
