// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Starts the `ui-driver` MCP server (Cua Driver) on macOS, Windows and Linux.
 *
 * Its installer puts the program in a different place on each system, and only
 * some of those paths carry the version. So .mcp.json names this script, which
 * finds the program and refuses any version but the pinned one.
 *
 * Usage in .mcp.json:
 *   "command": "node",
 *   "args": ["scripts/run-ui-driver.mjs", "mcp", "--legacy-mcp"]
 */
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The one version this project uses. To update: install it, test it, change it here. */
export const PINNED_VERSION = '0.86.0'

/**
 * @param {string} platform - `process.platform`
 * @param {string} home - the user's home folder
 * @returns {string} where the Cua Driver installer puts the program
 */
export function driverPath(platform, home) {
  return platform === 'win32'
    ? win32.join(home, 'AppData', 'Local', 'Programs', 'Cua', 'cua-driver', 'bin', 'cua-driver.exe')
    : posix.join(home, '.local', 'bin', 'cua-driver')
}

/**
 * @param {string | null} output - what `cua-driver --version` printed; null when it did not start
 * @returns {string | null} why the driver must not start, or null when it may
 */
export function versionProblem(output) {
  if (output === null) return `Cua Driver was not found. Install version ${PINNED_VERSION}.`
  const found = /^cua-driver (\S+)/m.exec(output)?.[1]
  if (found === PINNED_VERSION) return null
  return `This project uses Cua Driver ${PINNED_VERSION}, but ${found ?? 'an unknown version'} is installed.`
}

function main() {
  const program = driverPath(process.platform, homedir())
  const check = spawnSync(program, ['--version'], { encoding: 'utf8', timeout: 10_000, windowsHide: true })
  const problem = versionProblem(check.error ? null : check.stdout)
  if (problem) {
    console.error(`ui-driver: ${problem} Looked at: ${program}`)
    process.exit(1)
  }
  // The driver gets the client's own stdin, so it sees the client close it and stops by itself.
  const child = spawn(program, process.argv.slice(2), { stdio: 'inherit', windowsHide: true })
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill(signal))
  child.on('error', (err) => {
    console.error('ui-driver: could not start:', err.message)
    process.exit(1)
  })
  child.on('exit', (code) => process.exit(code ?? 1))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
