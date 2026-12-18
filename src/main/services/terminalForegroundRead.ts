// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What is in front in a terminal, read main side for `TerminalService` (spec
 * 025, 025-FR-061; solution design § 9.4, Q8). The browser send guard
 * (`browser/capture/BrowserTargetStatus.ts`) turns a read into its verdict.
 *
 * - macOS and Linux: node-pty's `IPty.process`, the foreground process
 *   group's name.
 * - Windows: node-pty only ever names the shell there, so the read walks the
 *   shell's child processes in the shared process snapshot
 *   (`process/processSnapshot.ts`) – see {@link windowsForeground}. Display
 *   accepts a snapshot up to {@link DISPLAY_MAX_AGE_MS} old and, when there is
 *   none, answers `unknown` (`fresh: false`) and starts one; a send waits up to
 *   {@link SEND_LOOKUP_TIMEOUT_MS} for a new one, else `unknown`.
 * - The terminal's own shell in front reads as `shell`; any other program as
 *   `program`, by name; an unreadable foreground as `unknown`; an unknown id
 *   as null.
 *
 * Launcher scripts (#530 N2, SEC-4): a launcher that does not `exec` its
 * program (`#!/bin/sh` then `node cli.js`) keeps a shell as the leader of the
 * foreground process group, so node-pty names that shell (`bash` on macOS,
 * `sh` on Linux) while the agent runs. On macOS and Linux a shell-named
 * foreground is therefore checked against a `ps` snapshot
 * ({@link launchedProgram}): when the foreground group is not the terminal's
 * own shell and holds a program that is not a shell, the read is that
 * program. A bare nested shell the user typed (nothing running in it) still
 * reads as a shell, and so does anything inside the start-up window. Display
 * uses a snapshot up to {@link DISPLAY_MAX_AGE_MS} old (else the plain read,
 * and one is started); a send takes a new one, waiting at most
 * {@link SEND_LOOKUP_TIMEOUT_MS}, else the plain read.
 *
 * Start-up window: the bootstrap prints its marker *before* it execs the
 * login shell, so the login shell's start-up files run afterwards with short
 * helpers in front – `path_helper` from macOS's `/etc/zprofile`, and whatever
 * the user's rc files run (`brew shellenv`, `oh-my-posh`, …). A prompt typed
 * then would land in the shell, so until the terminal's first typed input or
 * {@link START_UP_WINDOW_MS} after spawn, whichever comes first, a program in
 * front reads as the shell. Nothing the user started can be in front before
 * they typed; an agent launched by an rc file shows after the window.
 */
import { platform as osPlatform } from 'os'
import { isForegroundBusy, normaliseProcessName } from './terminalForeground'
import { sharedPosixProcessSnapshot, sharedProcessSnapshot, type ProcessSnapshot, type WinProcRow } from './process/processSnapshot'
import { SHELL_NAMES } from './terminal/promptGuard'
import { withTimeout } from '../utils/withTimeout'
import { logger } from './LoggingService'

/** Oldest Windows snapshot the toolbar's status accepts (design Q8). */
export const DISPLAY_MAX_AGE_MS = 10_000

/** Longest a send waits for a new Windows snapshot before reading `unknown` (design Q8). */
export const SEND_LOOKUP_TIMEOUT_MS = 3_000

/** How long after spawn, without input, a program in front still reads as the shell starting up. */
export const START_UP_WINDOW_MS = 10_000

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

/** A terminal's foreground as read main side. */
export type ForegroundRead =
  | { readonly kind: 'shell'; readonly name: string }
  | { readonly kind: 'program'; readonly name: string }
  | { readonly kind: 'unknown'; readonly fresh: boolean }

/** The part of a terminal the reader needs (`TerminalService`'s instance). */
export interface ForegroundTerminal {
  readonly ptyProcess: { readonly process: string }
  /** OS pid of the PTY's shell; main-only, never from the renderer. */
  readonly pid?: number
  readonly shellNames: ReadonlySet<string>
  readonly spawnedAtMs: number
  /** Set by the first write to the terminal that is not an escape sequence (xterm's replies are). */
  readonly inputSeen?: boolean
}

export interface ForegroundReaderOptions {
  readonly platform?: () => NodeJS.Platform
  readonly snapshot?: () => ProcessSnapshot
  /** The `ps` snapshot of macOS and Linux, for the launcher check. */
  readonly posixSnapshot?: () => ProcessSnapshot
  readonly now?: () => number
}

const UNKNOWN: ForegroundRead = { kind: 'unknown', fresh: true }
const UNKNOWN_STALE: ForegroundRead = { kind: 'unknown', fresh: false }

export class TerminalForegroundReader {
  private readonly platform: () => NodeJS.Platform
  private readonly snapshot: () => ProcessSnapshot
  private readonly posixSnapshot: () => ProcessSnapshot
  private readonly now: () => number

  constructor(
    private readonly lookup: (terminalId: string) => ForegroundTerminal | undefined,
    options: ForegroundReaderOptions = {}
  ) {
    this.platform = options.platform ?? osPlatform
    this.snapshot = options.snapshot ?? sharedProcessSnapshot
    this.posixSnapshot = options.posixSnapshot ?? sharedPosixProcessSnapshot
    this.now = options.now ?? Date.now
  }

  /**
   * Whether a program other than the shell is in front (`TerminalService.getActivity`).
   * On Windows node-pty names only the shell, so the answer is `known: false`.
   *
   * @returns null for an unknown id
   */
  activity(terminalId: string): { busy: boolean; known: boolean } | null {
    const terminal = this.lookup(terminalId)
    if (!terminal) return null
    if (this.platform() === 'win32') return { busy: false, known: false }
    const foreground = ptyForeground(terminal)
    if (foreground === null) return { busy: false, known: false }
    return { busy: isForegroundBusy(foreground, terminal.shellNames), known: true }
  }

  /** The foreground for display: never waits; on Windows a missing or old snapshot reads `unknown` and starts a new one. */
  read(terminalId: string): ForegroundRead | null {
    const terminal = this.lookup(terminalId)
    if (!terminal) return null
    if (this.platform() !== 'win32') return this.fromPty(terminal, this.displayPosixRows(terminal))
    const snapshot = this.snapshot()
    const reading = snapshot.latest(DISPLAY_MAX_AGE_MS)
    if (reading !== null) return this.fromRows(terminal, reading.rows)
    snapshot.read(DISPLAY_MAX_AGE_MS).catch((error: unknown) => {
      logger.debug('Terminal foreground: process snapshot failed', { error: error instanceof Error ? error.name : 'other' })
    })
    return UNKNOWN_STALE
  }

  /**
   * The foreground at send: on Windows a snapshot taken after the send began,
   * waiting at most {@link SEND_LOOKUP_TIMEOUT_MS}. Never an earlier one,
   * however young: it may predate an agent just started (a bare shell, so the
   * prompt is refused) or an agent that has just quit (so the prompt would be
   * typed into the shell). Never rejects.
   */
  async readAtSend(terminalId: string): Promise<ForegroundRead | null> {
    if (this.lookup(terminalId) === undefined) return null
    if (this.platform() !== 'win32') return this.readPosixAtSend(terminalId)
    try {
      const reading = await withTimeout(this.snapshot().readFresh(), SEND_LOOKUP_TIMEOUT_MS, 'Process snapshot')
      // The terminal may have closed while the snapshot ran.
      const terminal = this.lookup(terminalId)
      return terminal === undefined ? null : this.fromRows(terminal, reading.rows)
    } catch (error) {
      logger.debug('Terminal foreground: no process snapshot for the send', { error: error instanceof Error ? error.name : 'other' })
      return this.lookup(terminalId) === undefined ? null : UNKNOWN
    }
  }

  /** Whether `terminalId` is still inside its start-up window (logged with a refusal); false for an unknown id. */
  startingUpFor(terminalId: string): boolean {
    const terminal = this.lookup(terminalId)
    return terminal !== undefined && this.startingUp(terminal)
  }

  /**
   * The read of macOS and Linux. `rows`, a `ps` snapshot, is consulted only
   * for a shell-named foreground ({@link launchedProgram}); null keeps the
   * plain read.
   */
  private fromPty(terminal: ForegroundTerminal, rows: readonly WinProcRow[] | null = null): ForegroundRead {
    const foreground = ptyForeground(terminal)
    if (foreground === null || normaliseProcessName(foreground) === '') return UNKNOWN
    const launched = rows !== null && this.mayBeLauncher(terminal, foreground) ? launchedProgram(rows, terminal) : null
    return this.classify(terminal, launched ?? foreground)
  }

  /** A shell names the foreground after the start-up window: the only case the `ps` snapshot can change. */
  private mayBeLauncher(terminal: ForegroundTerminal, foreground: string): boolean {
    return !this.startingUp(terminal) && isShellName(normaliseProcessName(foreground), terminal.shellNames)
  }

  /** The display's `ps` rows: a snapshot up to {@link DISPLAY_MAX_AGE_MS} old, else none (and a new one is started). */
  private displayPosixRows(terminal: ForegroundTerminal): readonly WinProcRow[] | null {
    const foreground = ptyForeground(terminal)
    if (foreground === null || !this.mayBeLauncher(terminal, foreground)) return null
    const snapshot = this.posixSnapshot()
    const reading = snapshot.latest(DISPLAY_MAX_AGE_MS)
    if (reading !== null) return reading.rows
    snapshot.read(DISPLAY_MAX_AGE_MS).catch((error: unknown) => {
      logger.debug('Terminal foreground: ps snapshot failed', { error: error instanceof Error ? error.name : 'other' })
    })
    return null
  }

  /** The send's read of macOS and Linux: a new `ps` snapshot for a shell-named foreground, bounded; the plain read when it fails. */
  private async readPosixAtSend(terminalId: string): Promise<ForegroundRead | null> {
    const terminal = this.lookup(terminalId)
    if (terminal === undefined) return null
    const foreground = ptyForeground(terminal)
    if (foreground === null || !this.mayBeLauncher(terminal, foreground)) return this.fromPty(terminal)
    let rows: readonly WinProcRow[] | null = null
    try {
      rows = (await withTimeout(this.posixSnapshot().read(0), SEND_LOOKUP_TIMEOUT_MS, 'Process snapshot')).rows
    } catch (error) {
      logger.debug('Terminal foreground: no ps snapshot for the send', { error: error instanceof Error ? error.name : 'other' })
    }
    // The terminal may have closed while the snapshot ran.
    const current = this.lookup(terminalId)
    return current === undefined ? null : this.fromPty(current, rows)
  }

  private fromRows(terminal: ForegroundTerminal, rows: readonly WinProcRow[]): ForegroundRead {
    const pid = terminal.pid
    if (pid === undefined || !Number.isSafeInteger(pid) || pid <= 0) return UNKNOWN
    const name = windowsForeground(rows, pid, terminal.shellNames)
    return name === null ? UNKNOWN : this.classify(terminal, name)
  }

  private classify(terminal: ForegroundTerminal, foreground: string): ForegroundRead {
    const name = normaliseProcessName(foreground)
    if (terminal.shellNames.has(name)) return { kind: 'shell', name }
    if (this.startingUp(terminal)) return { kind: 'shell', name: shellLabel(terminal) ?? name }
    return { kind: 'program', name }
  }

  private startingUp(terminal: ForegroundTerminal): boolean {
    return terminal.inputSeen !== true && this.now() - terminal.spawnedAtMs < START_UP_WINDOW_MS
  }
}

/** node-pty's foreground name, or null when it gives none or the read throws (the process exited). */
function ptyForeground(terminal: ForegroundTerminal): string | null {
  try {
    const foreground = terminal.ptyProcess.process
    return typeof foreground === 'string' ? foreground : null
  } catch {
    return null
  }
}

/** The name the terminal's interactive shell shows as: the last one recorded (`$SHELL`, or `sh` for the fast e2e shell). */
function shellLabel(terminal: ForegroundTerminal): string | undefined {
  return [...terminal.shellNames].at(-1)
}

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
  return walkToProgram(rows, rootPid, (name) => shellNames.has(name) || NESTED_SHELLS.has(name))?.name ?? null
}

/** Whether `name` (normalised) is a shell: the terminal's own, or one of 025-FR-061's. */
function isShellName(name: string, shellNames: ReadonlySet<string>): boolean {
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
export function launchedProgram(rows: readonly WinProcRow[], terminal: Pick<ForegroundTerminal, 'pid' | 'shellNames'>): string | null {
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
