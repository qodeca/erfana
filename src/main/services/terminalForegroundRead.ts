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
 *   shell's child processes in a process snapshot of its own, read without
 *   PowerShell (`process/nativeProcessList.ts`, #698) – see
 *   `windowsForeground` in `terminalProcessTree.ts`. Display
 *   accepts a snapshot up to {@link DISPLAY_MAX_AGE_MS} old and, when there is
 *   none, answers `unknown` (`fresh: false`) and starts one; a send waits up to
 *   {@link SEND_LOOKUP_TIMEOUT_MS} for a new one, else `unknown`.
 * - Windows with Git Bash: a program it starts has a parent that has already
 *   ended, so the walk stops at `bash`. When it stops at such a shell, the
 *   console's own process list (`process/consoleProcessList.ts`) names what the
 *   walk missed – see `consoleForeground` in `terminalProcessTree.ts` (#723).
 * - The terminal's own shell in front reads as `shell`; any other program as
 *   `program`, by name; an unreadable foreground as `unknown`; an unknown id
 *   as null.
 *
 * Launcher scripts (#530 N2, SEC-4): a launcher that does not `exec` its
 * program (`#!/bin/sh` then `node cli.js`) keeps a shell as the leader of the
 * foreground process group, so node-pty names that shell (`bash` on macOS,
 * `sh` on Linux) while the agent runs. On macOS and Linux a shell-named
 * foreground is therefore checked against a `ps` snapshot
 * (`launchedProgram`): when the foreground group is not the terminal's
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
import { sharedNativeProcessSnapshot } from './process/nativeProcessList'
import { sharedPosixProcessSnapshot, type ProcessSnapshot, type WinProcRow } from './process/processSnapshot'
import { readConsoleProcessList, type ConsoleProcessList } from './process/consoleProcessList'
import { consoleForeground, isShellName, launchedProgram, ORPHANING_SHELLS, shellTree, windowsForeground, windowsShells } from './terminalProcessTree'
import { withTimeout } from '../utils/withTimeout'
import { logger } from './LoggingService'

/** Oldest Windows snapshot the toolbar's status accepts (design Q8). */
export const DISPLAY_MAX_AGE_MS = 10_000

/** Longest a send waits for a new Windows snapshot before reading `unknown` (design Q8). */
export const SEND_LOOKUP_TIMEOUT_MS = 3_000

/** Less time than this left of a look, and the console is not read: the answer would come too late. */
const MIN_CONSOLE_READ_MS = 100

/** How long after spawn, without input, a program in front still reads as the shell starting up. */
export const START_UP_WINDOW_MS = 10_000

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
  /** The Windows console's process list, for programs Git Bash started. */
  readonly consoleList?: ConsoleProcessList
  readonly now?: () => number
}

/** One console read kept for the display, by the shell's pid. */
interface ConsoleReading {
  readonly pids: ReadonlySet<number>
  readonly takenAtMs: number
}

const UNKNOWN: ForegroundRead = { kind: 'unknown', fresh: true }
const UNKNOWN_STALE: ForegroundRead = { kind: 'unknown', fresh: false }

export class TerminalForegroundReader {
  private readonly platform: () => NodeJS.Platform
  private readonly snapshot: () => ProcessSnapshot
  private readonly posixSnapshot: () => ProcessSnapshot
  private readonly now: () => number
  private readonly consoleList: ConsoleProcessList
  /** The last console read per shell pid, for {@link read}; entries older than the display limit are dropped. */
  private readonly consoles = new Map<number, ConsoleReading>()
  private readonly consoleReads = new Set<number>()
  /** The program last found alone, by shell pid; a send that finds the shell ends it: an agent's tools on the same console must not hide it. */
  private readonly programs = new Map<number, number>()
  private readonly consoleFailures = new Set<string>()

  constructor(
    private readonly lookup: (terminalId: string) => ForegroundTerminal | undefined,
    options: ForegroundReaderOptions = {}
  ) {
    this.platform = options.platform ?? osPlatform
    this.snapshot = options.snapshot ?? sharedNativeProcessSnapshot
    this.posixSnapshot = options.posixSnapshot ?? sharedPosixProcessSnapshot
    this.now = options.now ?? Date.now
    this.consoleList = options.consoleList ?? readConsoleProcessList
  }

  /**
   * Whether a program other than the shell is in front (`TerminalService.getActivity`).
   * On Windows node-pty names only the shell, so the answer is `known: false`;
   * the restart prompt asks {@link activityNow}.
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

  /**
   * {@link activity} for the restart prompt (#382). On Windows it looks in a new
   * process snapshot for a program that runs in the terminal's shell, or in a
   * shell inside it, waiting at most {@link SEND_LOOKUP_TIMEOUT_MS}; a slow or
   * failed look answers `known: false`, so a restart is never held up. Several
   * programs count too: a background job is work a restart would end. Never rejects.
   */
  async activityNow(terminalId: string): Promise<{ busy: boolean; known: boolean } | null> {
    if (this.platform() !== 'win32') return this.activity(terminalId)
    const before = this.lookup(terminalId)
    if (before === undefined) return null
    try {
      const { rows, members, consoleFailed } = await this.lookNow(before)
      const terminal = this.lookup(terminalId)
      if (terminal === undefined) return null
      const tree = usablePid(terminal) ? shellTree(rows, terminal.pid, windowsShells(terminal.shellNames), members) : null
      if (tree === null) return { busy: false, known: false }
      const found = tree.programs.length > 0
      return { busy: found && !this.startingUp(terminal), known: found || !consoleFailed }
    } catch (error) {
      logger.debug('Terminal activity: no process snapshot', { error: error instanceof Error ? error.name : 'other' })
      return this.lookup(terminalId) === undefined ? null : { busy: false, known: false }
    }
  }

  /** The foreground for display: waits for no other process; on Windows a missing or old snapshot reads `unknown` and starts a new one. */
  read(terminalId: string): ForegroundRead | null {
    const terminal = this.lookup(terminalId)
    if (!terminal) return null
    if (this.platform() !== 'win32') return this.fromPty(terminal, this.displayPosixRows(terminal))
    const snapshot = this.snapshot()
    const reading = snapshot.latest(DISPLAY_MAX_AGE_MS)
    if (reading !== null) {
      if (!needsConsole(terminal, reading.rows)) return this.fromRows(terminal, reading.rows)
      const members = this.displayConsole(terminal.pid)
      return members === null ? UNKNOWN_STALE : this.fromRows(terminal, reading.rows, members)
    }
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
    const before = this.lookup(terminalId)
    if (before === undefined) return null
    if (this.platform() !== 'win32') return this.readPosixAtSend(terminalId)
    try {
      const { rows, members } = await this.lookNow(before)
      // The terminal may have closed while the snapshot ran.
      const terminal = this.lookup(terminalId)
      return terminal === undefined ? null : this.fromRows(terminal, rows, members, true)
    } catch (error) {
      logger.debug('Terminal foreground: no process snapshot for the send', { error: error instanceof Error ? error.name : 'other' })
      return this.lookup(terminalId) === undefined ? null : UNKNOWN
    }
  }

  /**
   * A new Windows snapshot and, when the walk through it stops at a shell that
   * orphans its programs, the console's list, read after it. Both together wait
   * at most {@link SEND_LOOKUP_TIMEOUT_MS}: the console gets what the snapshot
   * left. A failed or late console read leaves the plain walk: normally the
   * shell, so a prompt is refused as before and does not pass as `unknown`.
   */
  private async lookNow(
    terminal: ForegroundTerminal
  ): Promise<{ rows: readonly WinProcRow[]; members?: ReadonlySet<number>; consoleFailed: boolean }> {
    const startedAtMs = this.now()
    const { rows } = await withTimeout(this.snapshot().readFresh(), SEND_LOOKUP_TIMEOUT_MS, 'Process snapshot')
    if (!needsConsole(terminal, rows)) return { rows, consoleFailed: false }
    const leftMs = Math.min(SEND_LOOKUP_TIMEOUT_MS, SEND_LOOKUP_TIMEOUT_MS - (this.now() - startedAtMs))
    if (leftMs < MIN_CONSOLE_READ_MS) return { rows, consoleFailed: true }
    try {
      return { rows, members: new Set(await withTimeout(this.consoleList(terminal.pid), leftMs, 'Console process list')), consoleFailed: false }
    } catch (error) {
      this.noteConsoleFailure(error)
      return { rows, consoleFailed: true }
    }
  }

  /** One warning per reason; it says why Git Bash prompts are refused, and holds nothing the user typed. */
  private noteConsoleFailure(error: unknown): void {
    const reason = error instanceof Error ? error.message : 'other'
    if (this.consoleFailures.has(reason)) return
    this.consoleFailures.add(reason)
    logger.warn('Terminal foreground: the console process list could not be read', { reason })
  }

  /** The display's console read: one up to {@link DISPLAY_MAX_AGE_MS} old, else null (and a new one is started). */
  private displayConsole(shellPid: number): ReadonlySet<number> | null {
    for (const [pid, reading] of this.consoles) {
      if (this.now() - reading.takenAtMs >= DISPLAY_MAX_AGE_MS) this.consoles.delete(pid)
    }
    const young = this.consoles.get(shellPid)
    if (young !== undefined) return young.pids
    if (this.consoleReads.has(shellPid)) return null
    this.consoleReads.add(shellPid)
    const takenAtMs = this.now()
    this.consoleList(shellPid)
      .then((pids) => new Set(pids))
      // The plain walk stands when the console cannot be read.
      .catch((error: unknown) => {
        this.noteConsoleFailure(error)
        return new Set<number>()
      })
      .then((pids) => {
        this.consoles.set(shellPid, { pids, takenAtMs })
        this.consoleReads.delete(shellPid)
      })
    return null
  }

  /** Whether `terminalId` is still inside its start-up window (logged with a refusal); false for an unknown id. */
  startingUpFor(terminalId: string): boolean {
    const terminal = this.lookup(terminalId)
    return terminal !== undefined && this.startingUp(terminal)
  }

  /**
   * The read of macOS and Linux. `rows`, a `ps` snapshot, is consulted only
   * for a shell-named foreground (`launchedProgram`); null keeps the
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

  private fromRows(terminal: ForegroundTerminal, rows: readonly WinProcRow[], members?: ReadonlySet<number>, atSend = false): ForegroundRead {
    if (!usablePid(terminal)) return UNKNOWN
    if (members === undefined) {
      const name = windowsForeground(rows, terminal.pid, terminal.shellNames)
      return name === null ? UNKNOWN : this.classify(terminal, name)
    }
    const found = consoleForeground(rows, terminal.pid, terminal.shellNames, members, this.programs.get(terminal.pid))
    if (found === null) return UNKNOWN
    const read = this.classify(terminal, found.name)
    if (read.kind === 'program') this.programs.set(terminal.pid, found.pid)
    else if (atSend) this.programs.delete(terminal.pid)
    return read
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

function usablePid(terminal: ForegroundTerminal): terminal is ForegroundTerminal & { readonly pid: number } {
  return terminal.pid !== undefined && Number.isSafeInteger(terminal.pid) && terminal.pid > 0
}

/** Whether the tree shows no program but a shell of {@link ORPHANING_SHELLS}, whose programs it may miss. */
function needsConsole(terminal: ForegroundTerminal, rows: readonly WinProcRow[]): terminal is ForegroundTerminal & { readonly pid: number } {
  if (!usablePid(terminal)) return false
  const tree = shellTree(rows, terminal.pid, windowsShells(terminal.shellNames))
  return tree !== null && tree.programs.length === 0 && tree.shells.some((row) => ORPHANING_SHELLS.has(normaliseProcessName(row.name)))
}
