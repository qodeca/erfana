// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The processes that share one Windows terminal's console (#723).
 *
 * Git Bash starts a program from a short-lived copy of itself, so the program's
 * parent pid names a process that has already ended, and a walk down the
 * process tree never reaches it. The console still lists it. Read in a
 * `utilityProcess` child (`console-list.process.ts`), because node-pty's own
 * `child_process.fork` helper cannot run with the `RunAsNode` fuse off (#296).
 */
import { utilityProcess } from 'electron'
import { join } from 'path'
import { TimeoutError } from '../../utils/withTimeout'

/** Reads the pids on the console of the shell `shellPid`; rejects when it cannot. */
export type ConsoleProcessList = (shellPid: number) => Promise<readonly number[]>

/** Longest one read may take; the child is ended then. It normally takes well under half a second. */
export const CONSOLE_LIST_TIMEOUT_MS = 2_000

/** {@link ConsoleProcessList} of this host: one child per read, always ended. */
export const readConsoleProcessList: ConsoleProcessList = (shellPid) =>
  new Promise((resolve, reject) => {
    // Emitted alongside the main bundle (see electron.vite.config.ts).
    const child = utilityProcess.fork(join(__dirname, 'process', 'console-list.process.js'), [], { serviceName: 'console-list' })
    let done = false
    // A child that has not started yet cannot be ended, so end it then.
    child.once('spawn', () => {
      if (done) child.kill()
    })
    child.on('error', () => finish(() => reject(new Error('Console list process failed'))))
    // Once only: ending the child makes it emit `exit`.
    const finish = (settle: () => void): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      settle()
      child.kill()
    }
    const timer = setTimeout(() => finish(() => reject(new TimeoutError('Console process list', CONSOLE_LIST_TIMEOUT_MS))), CONSOLE_LIST_TIMEOUT_MS)
    child.once('message', (message?: { pids?: number[]; error?: string }) =>
      // Windows reports a failed read as an empty list; a real one always holds the shell.
      finish(() => (Array.isArray(message?.pids) && message.pids.includes(shellPid) ? resolve(message.pids) : reject(new Error(message?.error ?? 'No console process list'))))
    )
    child.once('exit', (code) => finish(() => reject(new Error(`Console list process exited with code ${code}`))))
    child.postMessage({ shellPid })
  })
