// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The real process side of the supervisor: start a session program and stop
 * one the supervisor started. Tests replace both with fakes.
 *
 * No shell is used, so a prompt can never be read as shell syntax; on
 * Windows the command must therefore be an `.exe` on PATH (or a full path),
 * not a `.cmd` shim.
 *
 * Stopping goes by the child's own PID only (project rule: never by
 * command-line pattern). On Windows `taskkill /PID <pid> /T /F` also ends the
 * programs that session itself started (its tool calls); elsewhere the child
 * gets SIGTERM.
 */
import { execFile, spawn as nodeSpawn } from 'node:child_process'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'

const TAIL_BYTES = 8192

/**
 * Start `command args` in `cwd` with `env`; its output is appended to
 * `logPath`, and the last few KB are kept for classifying its end.
 * @returns {{ pid: number|undefined, tail(): string, onExit(cb: (code: number|null, signal: string|null) => void): void }}
 */
export function spawnSession(command, args, { cwd, env, logPath }) {
  const log = fs.createWriteStream(logPath, { flags: 'a' })
  const child = nodeSpawn(command, args, { cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let tail = ''
  const keep = (chunk) => {
    log.write(chunk)
    tail = (tail + chunk.toString('utf8')).slice(-TAIL_BYTES)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const listeners = []
  let ended = false
  const end = (code, signal) => {
    if (ended) return
    ended = true
    log.end()
    for (const cb of listeners) cb(code, signal)
  }
  // `error` (program not found, no permission) may come without `exit`.
  child.on('error', (err) => {
    keep(Buffer.from(`\n[supervisor] could not start ${command}: ${err.message}\n`))
    end(-1, null)
  })
  child.on('exit', (code, signal) => end(code, signal))
  return { pid: child.pid, tail: () => tail, onExit: (cb) => listeners.push(cb), child }
}

/** Stop a session this supervisor started. Errors (already gone) are reported, not thrown. */
export function stopSession(handle, log = console.error) {
  if (!handle?.child || handle.pid === undefined) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(handle.pid), '/T', '/F'], { windowsHide: true }, (err) => {
      if (err) log(`[supervisor] taskkill /PID ${handle.pid}: ${err.message.split('\n')[0]}`)
    })
  } else {
    handle.child.kill('SIGTERM')
  }
}

/** Whether a process with `pid` exists (signal 0 sends nothing). */
export function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}
