// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAlive, spawnSession, stopSession } from './process.mjs'

const exited = (handle) => new Promise((resolve) => handle.onExit((code, signal) => resolve({ code, signal })))

// These start a real `node` child – a program this test owns – never a Claude session.
describe('session process', () => {
  let dir
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-proc-'))
  })
  // maxRetries: a session's log file may still be opening when its exit is reported, and a file made while
  // the folder is being deleted fails the delete with ENOTEMPTY (seen on a loaded machine).
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))

  it('passes arguments without a shell, logs output, keeps its tail and reports the exit code', async () => {
    const logPath = path.join(dir, 'out.log')
    const h = spawnSession(process.execPath, ['-e', 'console.log(process.argv[1]); process.exit(3)', '$(whoami) & echo hi'], { cwd: dir, env: process.env, logPath })
    expect(await exited(h)).toEqual({ code: 3, signal: null })
    expect(h.tail()).toContain('$(whoami) & echo hi')
    // The log stream flushes after exit; poll the file rather than sleep a fixed time.
    await expect.poll(() => fs.existsSync(logPath) && fs.readFileSync(logPath, 'utf8')).toContain('$(whoami) & echo hi')
  })

  it('reports a program that does not exist as an exit with code -1', async () => {
    const h = spawnSession(path.join(dir, 'no-such-program'), [], { cwd: dir, env: process.env, logPath: path.join(dir, 'o.log') })
    expect((await exited(h)).code).toBe(-1)
    expect(h.tail()).toMatch(/could not start/)
  })

  it('stops a session it started, by its PID', async () => {
    const h = spawnSession(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: dir, env: process.env, logPath: path.join(dir, 'o.log') })
    expect(isAlive(h.pid)).toBe(true)
    const done = exited(h)
    stopSession(h)
    await done
    await expect.poll(() => isAlive(h.pid)).toBe(false)
  })

  it('ignores a handle it did not start', () => {
    expect(() => stopSession({ pid: process.pid })).not.toThrow()
    expect(isAlive(process.pid)).toBe(true)
  })
})
