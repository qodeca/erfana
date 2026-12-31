// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A process snapshot with a cache (spec 025 solution design § 9.4, Q8), over
 * three queries: PowerShell on Windows ({@link windowsQuery}), `ps` on macOS
 * and Linux ({@link posixQuery}, #530 slice 4, the send guard's launcher
 * check), and the native Windows list (`nativeProcessList.ts`, #698).
 *
 * Two readers need the Windows process tree. The Claude-status detector
 * (`WinClaudeProcessDetector`) needs command lines, so it pays for a
 * PowerShell start through {@link sharedProcessSnapshot}. The terminal
 * foreground reader (`terminalForegroundRead.ts`) needs only names and must
 * answer fast, so it has the native snapshot, with PowerShell as its fallback.
 * Of each snapshot at most one `read` query is in flight, and a reader says how
 * old a snapshot it accepts.
 *
 * - {@link ProcessSnapshot.latest}: the last snapshot when it is young enough,
 *   never starts a query.
 * - {@link ProcessSnapshot.read}: the last snapshot when young enough, else
 *   the query already in flight, else a new one. A failed query is not kept,
 *   so the next read retries.
 * - Age is counted from the moment the query started, so a slow PowerShell
 *   never makes a snapshot look newer than it is; a snapshot is young enough
 *   while its age is strictly below the limit (a limit of 0 always queries).
 *
 * The query (moved here from `WinClaudeProcessDetector.ts`) projects pid,
 * parent pid, image name, command line and start time. Security: `powershell.exe` is
 * resolved by absolute path off `%SystemRoot%` (never PATH, never `pwsh`), the
 * query is a static string with no runtime value in it, and the child's cwd is
 * pinned to the trusted System32 PowerShell folder (no current-directory DLL
 * planting).
 *
 * @see docs/designs/context-meter/216-claude-status-bar.md §10
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
// Windows paths on any host, so the path logic is unit-testable off Windows.
import { win32 as winPath } from 'node:path'
import type { ExecLike } from '../claudeStatus/process/exec'

const execFileAsync = promisify(execFile)

/** Default exec: real `execFile`, promisified (forwards `cwd` for the DLL-plant defence). */
export const defaultExecFile: ExecLike = (file, args, opts) =>
  execFileAsync(file, args, opts).then((r) => ({ stdout: r.stdout.toString() }))

/** Per-query timeout (ms); PowerShell has a real cold-start cost. */
const EXEC_TIMEOUT_MS = 8000

/**
 * Stdout cap (16 MiB). The `Win32_Process` table is large on busy hosts and
 * Node's default 1 MiB cap would reject it with ENOBUFS.
 */
const EXEC_MAX_BUFFER = 16 * 1024 * 1024

/**
 * Static PowerShell query – NEVER interpolate any runtime value into this.
 *
 * `StartMs` is a numeric epoch-ms computed from `CreationDate`, converted to
 * UTC first and wrapped in try/catch so one unparseable date yields a null
 * instead of blanking the whole snapshot; a plain number also sidesteps
 * Windows PowerShell 5.1's `/Date(ms)/` JSON form. A one-row result still
 * unrolls to a bare object in 5.1; {@link parseWin32Processes} normalises it.
 */
export const PS_QUERY =
  "ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,@{N='StartMs';E={try{if($_.CreationDate){[long]([datetimeoffset]$_.CreationDate.ToUniversalTime()).ToUnixTimeMilliseconds()}else{$null}}catch{$null}}})"

/**
 * A normalised process row: a `Win32_Process` row on Windows, a `ps` row on
 * macOS and Linux. `startMs` is omitted when unparseable; `pgid` and `tpgid`
 * (the process group, and the foreground group of its controlling terminal)
 * come only from `ps`.
 */
export interface WinProcRow {
  pid: number
  ppid: number
  name: string
  commandLine: string
  startMs?: number
  pgid?: number
  tpgid?: number
}

/** One completed snapshot and the moment its query started. */
export interface ProcessSnapshotReading {
  readonly rows: readonly WinProcRow[]
  readonly takenAtMs: number
}

/** The query program cannot be located on this host (PowerShell without `%SystemRoot%` / `%windir%`, or no `ps`): a stable condition, not a transient failure. */
export class ProcessSnapshotUnavailable extends Error {
  constructor(message = 'PowerShell is not available: %SystemRoot% and %windir% are unset') {
    super(message)
    this.name = 'ProcessSnapshotUnavailable'
  }
}

/** Runs one query: the rows and the moment it started. Throws {@link ProcessSnapshotUnavailable} when its program is missing. */
export type SnapshotQuery = (exec: ExecLike, now: () => number) => Promise<ProcessSnapshotReading>

/** The Windows query: {@link PS_QUERY} through `powershell.exe`. */
export const windowsQuery: SnapshotQuery = async (exec, now) => {
  const powershell = resolvePowershell()
  if (powershell === undefined) throw new ProcessSnapshotUnavailable()
  const takenAtMs = now()
  const { stdout } = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', PS_QUERY], {
    timeout: EXEC_TIMEOUT_MS,
    maxBuffer: EXEC_MAX_BUFFER,
    cwd: winPath.dirname(powershell)
  })
  return { rows: parseWin32Processes(stdout), takenAtMs }
}

/** Where `ps` lives on macOS (`/bin/ps`) and Linux (`/bin/ps` or `/usr/bin/ps`); never looked up on PATH. */
const PS_PATHS = ['/bin/ps', '/usr/bin/ps'] as const

/**
 * Static `ps` arguments – no runtime value in them. Every process, with its
 * parent, its group, its terminal's foreground group, and its command name
 * last (a macOS command name is a path and may hold spaces).
 */
export const PS_ARGS = ['-A', '-o', 'pid=,ppid=,pgid=,tpgid=,comm='] as const

/**
 * The Linux form of {@link PS_ARGS}: the command line in place of the command
 * name. Linux's `comm` is the main thread's name, which a program may rename –
 * Node names its main thread `MainThread` – and which the kernel cuts to 15
 * characters; node-pty names the foreground by argv[0] of
 * `/proc/<pgrp>/cmdline`, so the snapshot names it the same way.
 */
export const PS_ARGS_LINUX = ['-A', '-o', 'pid=,ppid=,pgid=,tpgid=,args='] as const

/**
 * The macOS and Linux query for `platform` (#530 slice 4, SEC-4): one `ps`
 * run, used to tell a launcher script that keeps a shell in front from a bare
 * shell (`terminalForegroundRead.ts`).
 */
export function posixQueryFor(platform: NodeJS.Platform): SnapshotQuery {
  const linux = platform === 'linux'
  return async (exec, now) => {
    const ps = PS_PATHS.find((candidate) => existsSync(candidate))
    if (ps === undefined) throw new ProcessSnapshotUnavailable('ps is not available at /bin/ps or /usr/bin/ps')
    const takenAtMs = now()
    const { stdout } = await exec(ps, [...(linux ? PS_ARGS_LINUX : PS_ARGS)], { timeout: EXEC_TIMEOUT_MS, maxBuffer: EXEC_MAX_BUFFER, cwd: '/' })
    return { rows: parsePsProcesses(stdout, linux ? 'args' : 'comm'), takenAtMs }
  }
}

/** {@link posixQueryFor} this host. */
export const posixQuery: SnapshotQuery = posixQueryFor(process.platform)

/**
 * The absolute `powershell.exe` path off `%SystemRoot%` (or `%windir%`), or
 * undefined when neither is set – never guesses a drive.
 */
export function resolvePowershell(): string | undefined {
  const root = process.env.SystemRoot ?? process.env.windir
  if (!root) return undefined
  const p = winPath.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return winPath.isAbsolute(p) ? p : undefined
}

export class ProcessSnapshot {
  private last: ProcessSnapshotReading | null = null
  private inFlight: Promise<ProcessSnapshotReading> | null = null
  /** How many queries have started; the one `last` came from, by that count. */
  private started = 0
  private lastNumber = 0

  /**
   * @param exec Injected exec (real `execFile` by default; mocked in tests).
   * @param now Injected clock, so tests control snapshot age.
   */
  constructor(
    private readonly exec: ExecLike = defaultExecFile,
    private readonly now: () => number = Date.now,
    private readonly source: SnapshotQuery = windowsQuery
  ) {}

  /** The last snapshot when its age is below `maxAgeMs`, else null. Never starts a query. */
  latest(maxAgeMs: number): ProcessSnapshotReading | null {
    const last = this.last
    return last !== null && this.now() - last.takenAtMs < maxAgeMs ? last : null
  }

  /**
   * A snapshot younger than `maxAgeMs`: the last one, the one in flight, or a
   * new one. Rejects with {@link ProcessSnapshotUnavailable} when PowerShell
   * cannot be located, and with the exec's error on a spawn failure, timeout
   * or ENOBUFS (none of which is kept).
   */
  read(maxAgeMs: number): Promise<ProcessSnapshotReading> {
    const young = this.latest(maxAgeMs)
    if (young !== null) return Promise.resolve(young)
    if (this.inFlight !== null) return this.inFlight
    return this.start()
  }

  /**
   * A snapshot whose query starts with this call – never an older one,
   * whatever its age, and never a query already in flight (it may predate the
   * program the caller asks about). It starts at once, beside such a query,
   * so a send waits for one query, not two; a query started by an earlier
   * `readFresh` that is still in flight is not shared either (the check
   * before Enter must follow the paste). Rejects as {@link read} does.
   */
  readFresh(): Promise<ProcessSnapshotReading> {
    return this.start()
  }

  private start(): Promise<ProcessSnapshotReading> {
    const number = ++this.started
    const query = this.query(number).finally(() => {
      if (this.inFlight === query) this.inFlight = null
    })
    this.inFlight = query
    return query
  }

  private async query(number: number): Promise<ProcessSnapshotReading> {
    const reading = await this.source(this.exec, this.now)
    // A fresh read may overlap an older query: keep the newest started.
    if (number > this.lastNumber) {
      this.last = reading
      this.lastNumber = number
    }
    return reading
  }
}

let shared: ProcessSnapshot | null = null

/** The process-wide PowerShell snapshot, for the Claude-status detector (created on first use). */
export function sharedProcessSnapshot(): ProcessSnapshot {
  shared ??= new ProcessSnapshot()
  return shared
}

let sharedPosix: ProcessSnapshot | null = null

/** The process-wide `ps` snapshot of macOS and Linux (created on first use; the send guard's launcher check). */
export function sharedPosixProcessSnapshot(): ProcessSnapshot {
  sharedPosix ??= new ProcessSnapshot(defaultExecFile, Date.now, posixQuery)
  return sharedPosix
}

/** One `ps` line: pid, ppid, pgid, tpgid, then the command name (or command line) to the end of the line. */
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(.+?)\s*$/

/**
 * Parse {@link PS_ARGS} output (`from` `comm`, the default) or
 * {@link PS_ARGS_LINUX} output (`from` `args`) into rows. From `args` the name
 * is argv[0] – the line's first word: `ps` joins the arguments with spaces, so
 * an argv[0] path that itself holds a space is cut there and misnamed; the
 * launcher check therefore never lets a childless group leader's snapshot
 * name override node-pty's read (`launchedProgram`, fails closed) – and the
 * whole line is the command line. Tolerant: a line that does not match is
 * dropped, never thrown on.
 */
export function parsePsProcesses(stdout: string, from: 'comm' | 'args' = 'comm'): WinProcRow[] {
  const rows: WinProcRow[] = []
  for (const line of stdout.split('\n')) {
    const match = PS_LINE.exec(line)
    if (match === null) continue
    const [, pid, ppid, pgid, tpgid, rest] = match
    const name = from === 'args' ? rest.split(/\s/, 1)[0] : rest
    rows.push({ pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), tpgid: Number(tpgid), name, commandLine: from === 'args' ? rest : '' })
  }
  return rows
}

/**
 * Parse the `ConvertTo-Json` output of {@link PS_QUERY} into rows. Tolerant by
 * construction: empty input, malformed JSON and rows with non-integer pids are
 * dropped rather than thrown; a bare object reads as a one-row array.
 */
export function parseWin32Processes(stdout: string): WinProcRow[] {
  const text = stdout.trim()
  if (text === '') return []

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }

  const arr = Array.isArray(parsed) ? parsed : [parsed]
  const rows: WinProcRow[] = []
  for (const raw of arr) {
    const row = toRow(raw)
    if (row !== null) rows.push(row)
  }
  return rows
}

function toRow(raw: unknown): WinProcRow | null {
  if (raw === null || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>

  const pid = Number(obj.ProcessId)
  const ppid = Number(obj.ParentProcessId)
  if (!Number.isInteger(pid) || !Number.isInteger(ppid)) return null

  const name = typeof obj.Name === 'string' ? obj.Name : ''
  const commandLine = typeof obj.CommandLine === 'string' ? obj.CommandLine : ''
  const row: WinProcRow = { pid, ppid, name, commandLine }
  const startMs = startMsOf(obj.StartMs)
  if (startMs !== undefined) row.startMs = startMs
  return row
}

/**
 * `StartMs` as a number, or undefined. null/undefined must not coerce to 0
 * (`Number(null) === 0`); a `/Date(ms)/` or ISO string reads as NaN and a
 * negative epoch is implausible – both are dropped (no transcript floor).
 */
function startMsOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}
