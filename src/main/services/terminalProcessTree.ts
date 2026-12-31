// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What runs in a terminal, told from a list of processes: the pure walks behind
 * `terminalForegroundRead.ts`, which reads the lists and keeps the rules about
 * time (start-up window, age, limits).
 */
import { normaliseProcessName } from './terminalForeground'
import type { WinProcRow } from './process/processSnapshot'
import { SHELL_NAMES } from './terminal/promptGuard'

/** The part of a terminal {@link launchedProgram} needs. */
interface ShellOfTerminal {
  readonly pid?: number
  readonly shellNames: ReadonlySet<string>
}

/** Deepest chain of nested shells the Windows walk follows (a cycle guard). */
const MAX_WALK_DEPTH = 32

/** Console hosts that sit below a Windows shell without being what runs in it. */
const CONSOLE_HOSTS: ReadonlySet<string> = new Set(['conhost', 'openconsole'])

/**
 * Shells the Windows walk descends through to reach what runs inside them, on
 * top of the terminal's own shell names (`cmd` started from `pwsh`, Git Bash).
 * `wsl` is not here: what runs inside it is not in the Windows process table.
 */
const NESTED_SHELLS: ReadonlySet<string> = new Set(['cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh', 'fish', 'nu'])

/** Shells of Git Bash and other MSYS or Cygwin installs: their programs lose their parent (#723). */
export const ORPHANING_SHELLS: ReadonlySet<string> = new Set(['bash', 'sh', 'zsh', 'fish', 'dash'])

/**
 * The image name of what runs in the Windows terminal whose shell is
 * `rootPid`, or null when the snapshot cannot say.
 *
 * Windows has no foreground process group, so the walk starts at the shell
 * and follows its one child (console hosts ignored) while that child is
 * itself a shell; the first child that is not a shell is the program in
 * front, and a shell with no child is itself in front. Null when the shell is
 * not in the snapshot (it started after it) or a shell has several children
 * (a background job makes "in front" ambiguous). Programs below the first
 * non-shell – an agent's own tool shells – are never looked at, so an agent
 * running `bash` for a tool still reads as the agent.
 */
export function windowsForeground(rows: readonly WinProcRow[], rootPid: number, shellNames: ReadonlySet<string>): string | null {
  return walkToProgram(rows, rootPid, windowsShells(shellNames))?.name ?? null
}

/**
 * {@link windowsForeground} for a terminal whose walk stops at a shell that
 * orphans its programs (Git Bash), with `members`, the pids on its console.
 *
 * A console member no other member started ({@link consoleOrphans}) was started
 * by the shell. One program among them is in front, also when bare shells are
 * there too (a nested `bash` that runs it); several make "in front" ambiguous
 * (null), unless `known`, the program last found alone, is still one of them:
 * the others are then its tools, or started next to it. None leaves the shell.
 * A program left on the console – a background job, or one whose starter has
 * ended – reads as the program in front (owner-accepted, docs/security.md).
 */
export function consoleForeground(
  rows: readonly WinProcRow[],
  rootPid: number,
  shellNames: ReadonlySet<string>,
  members: ReadonlySet<number>,
  known?: number
): WinProcRow | null {
  const isShellNamed = windowsShells(shellNames)
  const plain = walkToProgram(rows, rootPid, isShellNamed)
  if (plain === null || !isShellNamed(normaliseProcessName(plain.name))) return plain
  const programs = shellTree(rows, rootPid, isShellNamed, members)?.programs ?? []
  if (programs.length > 1) return programs.find((row) => row.pid === known) ?? null
  return programs[0] ?? plain
}

/** Whether a normalised name is a shell the Windows walk goes through. */
export function windowsShells(shellNames: ReadonlySet<string>): (normalised: string) => boolean {
  return (name) => shellNames.has(name) || NESTED_SHELLS.has(name) || ORPHANING_SHELLS.has(name)
}

/**
 * Every shell reached from `rootPid` through shells only, and every program
 * directly inside one of them; null when the root is not in `rows`. With
 * `members`, the console's orphans count as started by those shells.
 */
export function shellTree(
  rows: readonly WinProcRow[],
  rootPid: number,
  isShellNamed: (normalised: string) => boolean,
  members?: ReadonlySet<number>
): { shells: WinProcRow[]; programs: WinProcRow[] } | null {
  const root = rows.find((row) => row.pid === rootPid)
  if (root === undefined) return null
  const shells: WinProcRow[] = []
  const programs: WinProcRow[] = []
  const visited = new Set<number>()
  const queue = [root, ...(members === undefined ? [] : consoleOrphans(rows, rootPid, members))]
  for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
    if (visited.has(row.pid)) continue
    visited.add(row.pid)
    const parent = row.pid
    if (parent !== rootPid && !isShellNamed(normaliseProcessName(row.name))) {
      programs.push(row)
      continue
    }
    shells.push(row)
    queue.push(...rows.filter((child) => child.ppid === parent && !CONSOLE_HOSTS.has(normaliseProcessName(child.name))))
  }
  return { shells, programs }
}

/**
 * The console's processes that none of its other processes started: their real
 * parent, a copy of the shell, has ended (its pid may even belong to an
 * unrelated process by now). Not the shell itself, a console host, or a
 * process of ours that is reading the console.
 */
function consoleOrphans(rows: readonly WinProcRow[], rootPid: number, members: ReadonlySet<number>): WinProcRow[] {
  return rows.filter(
    (row) =>
      members.has(row.pid) &&
      row.pid !== rootPid &&
      !members.has(row.ppid) &&
      row.ppid !== process.pid &&
      !CONSOLE_HOSTS.has(normaliseProcessName(row.name))
  )
}

/** Whether `name` (normalised) is a shell: the terminal's own, or one of 025-FR-061's. */
export function isShellName(name: string, shellNames: ReadonlySet<string>): boolean {
  return shellNames.has(name) || SHELL_NAMES.has(name)
}

/**
 * The program a launcher script runs while its shell leads the terminal's
 * foreground process group (macOS and Linux; #530 N2, SEC-4), or null when
 * the snapshot shows none.
 *
 * Null – the plain read stands – when the terminal's shell is not in the
 * snapshot, has no foreground group, or is itself the foreground group (the
 * bare prompt, or an rc helper); when the group's walk from its leader is
 * ambiguous (a shell with several children); when it ends at a shell (a
 * bare nested shell the user typed); and when it ends at the leader itself
 * (no child). The last one fails closed (#530 QG-7 S2): node-pty already
 * named the leader a shell, and `ps args` on Linux cuts an argv[0] path at
 * its first space (`/opt/my shells/bash` reads `/opt/my`), so the snapshot's
 * name for a childless leader must not override that read. Otherwise the
 * first program below the leader's chain of shells: the agent, never a tool
 * shell the agent runs.
 */
export function launchedProgram(rows: readonly WinProcRow[], terminal: ShellOfTerminal): string | null {
  const shellPid = terminal.pid
  if (shellPid === undefined) return null
  const group = rows.find((row) => row.pid === shellPid)?.tpgid
  if (group === undefined || group <= 0 || group === shellPid) return null
  const members = rows.filter((row) => row.pgid === group)
  const isShell = (name: string): boolean => isShellName(name, terminal.shellNames) || NESTED_SHELLS.has(name)
  const found = walkToProgram(members, group, isShell)
  if (found === null || found.pid === group || isShell(normaliseProcessName(found.name))) return null
  return found.name
}

/**
 * From `rootPid`, follow the one child (console hosts ignored) while it is a
 * shell; the first child that is not a shell is the program, and a shell with
 * no child is itself in front. Returns that process's row; null when the
 * root is not in `rows`, a shell has several children, or the chain is
 * deeper than the cycle guard.
 */
function walkToProgram(rows: readonly WinProcRow[], rootPid: number, isShellNamed: (normalised: string) => boolean): WinProcRow | null {
  const children = new Map<number, WinProcRow[]>()
  let root: WinProcRow | undefined
  for (const row of rows) {
    if (row.pid === rootPid) root = row
    if (row.pid === row.ppid || CONSOLE_HOSTS.has(normaliseProcessName(row.name))) continue
    const siblings = children.get(row.ppid)
    if (siblings) siblings.push(row)
    else children.set(row.ppid, [row])
  }
  if (root === undefined) return null
  const visited = new Set<number>([rootPid])
  let current: WinProcRow = root
  for (let depth = 0; depth < MAX_WALK_DEPTH; depth++) {
    const kids = (children.get(current.pid) ?? []).filter((row) => !visited.has(row.pid))
    if (kids.length === 0) return current
    if (kids.length > 1) return null
    const kid = kids[0]
    if (!isShellNamed(normaliseProcessName(kid.name))) return kid
    visited.add(kid.pid)
    current = kid
  }
  return null
}
