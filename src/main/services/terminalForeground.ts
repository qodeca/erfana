// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Name matching for "is a program other than the shell running in this
 * terminal?" (node-pty `IPty.process` names the foreground process).
 */
import path from 'path'

/** A process name reduced to a comparable form: no directory, no login dash, no `.exe`. */
export function normaliseProcessName(name: string): string {
  const base = path.posix.basename(name.replace(/\\/g, '/'))
  return base.replace(/^-+/, '').replace(/\.exe$/i, '').toLowerCase()
}

/**
 * The names the terminal's own shell can show up as: the file node-pty
 * spawned, the interactive shell the bootstrap execs into (`$SHELL`), and
 * `sh` for the fast e2e shell.
 */
export function shellProcessNames(
  spawnedShell: string,
  interactiveShell: string | undefined,
  fastShell: boolean
): Set<string> {
  const names = new Set<string>([normaliseProcessName(spawnedShell)])
  if (interactiveShell) names.add(normaliseProcessName(interactiveShell))
  if (fastShell) names.add('sh')
  names.delete('')
  return names
}

/** Whether `foreground` (as reported by node-pty) is something other than the shell. */
export function isForegroundBusy(foreground: string, shellNames: ReadonlySet<string>): boolean {
  const name = normaliseProcessName(foreground)
  if (name === '') return false
  return !shellNames.has(name)
}

/**
 * The `SHELL` to hand a POSIX terminal, so the bootstrap's `exec -l "$SHELL" -i` runs a shell main can name: the
 * environment's own when it has one, else the shell node-pty spawned (`getDefaultShell`'s fallback). Without
 * it the spawned shell fills `SHELL` in itself – bash from the passwd entry, or `/bin/sh` when there is none (a
 * container user) – and main, which names the idle shell from this same value ({@link shellProcessNames}),
 * would read that idle shell as a program in front: Restart would ask "A program is running" in a fresh
 * terminal. Nothing on Windows, whose shells are spawned directly.
 *
 * @param spawnedShell - The shell node-pty spawns
 * @param envShell - `SHELL` in the terminal's merged environment, if any
 * @param platform - The host platform
 * @returns `{ SHELL }` to add to the spawn environment, or nothing
 */
export function bootstrapShellEnv(
  spawnedShell: string,
  envShell: string | undefined,
  platform: NodeJS.Platform
): { SHELL?: string } {
  if (platform === 'win32' || (envShell !== undefined && envShell !== '')) return {}
  return { SHELL: spawnedShell }
}
