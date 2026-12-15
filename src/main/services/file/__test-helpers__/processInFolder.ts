// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A running process whose working folder is a given folder – the lock the
 * in-use probe exists for (#486) – for the Windows tests that need one.
 *
 * Node's `'spawn'` event only says that `CreateProcessW` returned. The child
 * has not run its start-up yet, and its handle on its working folder is not
 * held until it has, so a test that probes on `'spawn'` sometimes finds the
 * folder free – 39 red `Windows checks` runs, 20 Nov – 15 Dec 2026
 * (`docs/testing/flake-ledger.md`). The child started here prints its working
 * folder once its own code runs, and {@link startProcessInFolder} resolves on
 * that line.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

/** Reports the working folder once running, then stays alive until killed (or 30 s pass). */
const REPORT_FOLDER_THEN_WAIT = "process.stdout.write(process.cwd() + '\\n'); setTimeout(() => {}, 30000)"

/**
 * Starts a Node child with `folder` as its working folder and waits until the
 * child itself reports running there. The caller kills the child.
 *
 * @throws when the child fails to start, exits before reporting, or reports
 *   another folder; the child is killed first
 */
export async function startProcessInFolder(folder: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ['-e', REPORT_FOLDER_THEN_WAIT], {
    cwd: folder,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'ignore']
  })
  try {
    const reported = await firstLine(child)
    // `path.relative` compares the way the platform does (case-insensitively on Windows)
    if (path.relative(folder, reported) !== '') {
      throw new Error(`The child runs in ${reported}, not in ${folder}`)
    }
    return child
  } catch (error) {
    child.kill()
    throw error
  }
}

/** The child's first stdout line; rejects if it fails to start or exits first. */
function firstLine(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8')
      const end = output.indexOf('\n')
      if (end === -1) return
      cleanup()
      resolve(output.slice(0, end).trimEnd())
    }
    const onError = (error: Error): void => {
      cleanup()
      reject(error)
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      cleanup()
      reject(new Error(`The child exited (code ${code}, signal ${signal}) before reporting its working folder`))
    }
    const cleanup = (): void => {
      child.stdout?.off('data', onData)
      child.off('error', onError)
      child.off('exit', onExit)
    }
    if (!child.stdout) {
      reject(new Error('The child has no stdout pipe'))
      return
    }
    child.stdout.on('data', onData)
    child.once('error', onError)
    child.once('exit', onExit)
  })
}
