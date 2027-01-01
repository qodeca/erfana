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
import { systemEnv } from './lib/system-env.mjs'

/** The one version this project uses. To update: install it, test it, change it here. */
export const PINNED_VERSION = '0.86.0'
const HOW = 'docs/testing/manual/machine-setup.md, part A3'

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
  if (output === null) return `Cua Driver was not found. Install version ${PINNED_VERSION}: ${HOW}.`
  const found = /^cua-driver (\S+)/m.exec(output)?.[1]
  if (found === PINNED_VERSION) return null
  return `This project uses Cua Driver ${PINNED_VERSION}, but ${found ?? 'an unknown version'} is installed. See ${HOW}.`
}

/** The folders of the person, and where the programs of a Linux desktop find each other. */
const ALSO = new Set([
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'SESSIONNAME',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_DIRS', 'XDG_SESSION_ID',
  'AT_SPI_BUS_ADDRESS', 'SWAYSOCK', 'HYPRLAND_INSTANCE_SIGNATURE'
])

/**
 * The driver is the program of somebody else. It gets what it needs to run, and no key or token of the person. It also
 * sends usage events to its maker unless it is told not to. It sees the whole screen, so here it is told not to.
 * @param {NodeJS.ProcessEnv} env
 */
export const driverEnv = (env) => ({ ...systemEnv(env, (name) => ALSO.has(name) || name.startsWith('CUA_DRIVER_')), CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false', DO_NOT_TRACK: '1' })

function main() {
  const env = driverEnv(process.env)
  const program = driverPath(process.platform, homedir())
  const check = spawnSync(program, ['--version'], { env, encoding: 'utf8', timeout: 10_000, windowsHide: true })
  const problem = versionProblem(check.error ? null : check.stdout)
  if (problem) {
    console.error(`ui-driver: ${problem} Looked at: ${program}`)
    process.exit(1)
  }
  // The driver gets the client's own stdin, so it sees the client close it and stops by itself.
  const child = spawn(program, process.argv.slice(2), { env, stdio: 'inherit', windowsHide: true })
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill(signal))
  child.on('error', (err) => {
    console.error('ui-driver: could not start:', err.message)
    process.exit(1)
  })
  child.on('exit', (code) => process.exit(code ?? 1))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
