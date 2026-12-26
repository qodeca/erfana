// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LinuxClaudeProcessDetector } from './LinuxClaudeProcessDetector'

const SHELL = 2000
const BOOT_S = 1_700_000_000

describe.skipIf(process.platform === 'win32')('LinuxClaudeProcessDetector', () => {
  let root: string
  let now = 0

  beforeEach(() => {
    now = 0
    root = mkdtempSync(join(tmpdir(), 'erf-proc-'))
    writeFileSync(join(root, 'stat'), `cpu 1\nbtime ${BOOT_S}\n`)
    add(SHELL, 1, ['-bash'])
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function add(pid: number, ppid: number, args: string[], cwd = '/home/me/project', startTicks = 250): void {
    const dir = join(root, String(pid))
    mkdirSync(dir)
    writeFileSync(join(dir, 'stat'), `${pid} (x) S ${ppid} ${Array(17).fill(0).join(' ')} ${startTicks} 0\n`)
    writeFileSync(join(dir, 'cmdline'), args.map((arg) => `${arg}\0`).join(''))
    symlinkSync(cwd, join(dir, 'cwd'))
  }
  const detector = () => new LinuxClaudeProcessDetector(root, () => now)

  it('finds claude in the terminal, its folder and its start time', async () => {
    add(2001, SHELL, ['claude'])
    expect(await detector().isClaudeRunning(SHELL)).toEqual({
      running: true,
      cwd: '/home/me/project',
      startedAtMs: BOOT_S * 1000 + 2500
    })
  })

  it('finds a claude that node runs, below other programs', async () => {
    add(2001, SHELL, ['npm', 'exec'])
    add(2002, 2001, ['node', '/home/me/.npm-global/bin/claude', '--resume'])
    expect((await detector().isClaudeRunning(SHELL)).running).toBe(true)
  })

  it.each([
    ['a longer name', ['claude-foo']],
    ['a file argument', ['vim', '/tmp/claude-notes.txt']],
    ['claude inside one argument', ['bash', '-c', 'echo claude']]
  ])('does not take %s for claude', async (_name, args) => {
    add(2001, SHELL, args)
    expect(await detector().isClaudeRunning(SHELL)).toEqual({ running: false })
  })

  it('does not take a claude in another terminal', async () => {
    add(3000, 1, ['-bash'])
    add(3001, 3000, ['claude'])
    expect(await detector().isClaudeRunning(SHELL)).toEqual({ running: false })
  })

  it('says it reads the live folder', () => {
    expect(detector().resolvesLiveCwd).toBe(true)
  })

  it('asks again after a failed read, instead of keeping the wrong answer', async () => {
    const subject = new LinuxClaudeProcessDetector(join(root, 'later'), () => now)
    expect(await subject.isClaudeRunning(SHELL)).toEqual({ running: false })
    mkdirSync(join(root, 'later', '2001'), { recursive: true })
    writeFileSync(join(root, 'later', '2001', 'stat'), `2001 (x) S ${SHELL} ${Array(17).fill(0).join(' ')} 1 0\n`)
    writeFileSync(join(root, 'later', '2001', 'cmdline'), 'claude\0')
    expect((await subject.isClaudeRunning(SHELL)).running).toBe(true)
  })

  it('refuses a pid that is not one', async () => {
    expect(await detector().isClaudeRunning(-1)).toEqual({ running: false })
  })

  it.skipIf(process.platform !== 'linux')('finds a real process named claude on this machine', async () => {
    const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'erf-claude-')))
    const before = Date.now()
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30_000)'], { argv0: 'claude', cwd, stdio: 'ignore' })
    try {
      await new Promise((resolve, reject) => child.once('spawn', () => resolve(null)).once('error', reject))
      const real = new LinuxClaudeProcessDetector()
      await expect.poll(async () => { real.clearCache(); return (await real.isClaudeRunning(process.pid)).running }).toBe(true)
      const found = await real.isClaudeRunning(process.pid)
      expect(found.cwd).toBe(cwd)
      // btime is in whole seconds, so the start time may be off by one or two.
      expect(Math.abs((found.startedAtMs ?? 0) - before)).toBeLessThan(5_000)
    } finally {
      child.kill('SIGKILL')
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
