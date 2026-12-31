// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TerminalService - PTY Management
 *
 * Manages pseudo-terminals using node-pty for terminal emulation.
 * Follows the OOP service pattern established by ClaudeCliService.
 */

import { EventEmitter } from 'events'
import { existsSync } from 'fs'
import { homedir, platform as osPlatform } from 'os'
import type { IPty } from 'node-pty'
import type { ShellKind } from '../../shared/shellKind'
import { logger } from './LoggingService'
import { redactPath } from '../utils/redactUserInput'
import {
  buildWindowsBootstrap,
  isCmdExe,
  normalizeWindowsCwd,
  validateWindowsCwd
} from './WindowsTerminalBootstrap'
import { isWindowsLongPath } from './watcher/PlatformConfig'
import { bootstrapShellEnv, shellProcessNames } from './terminalForeground'
import { TerminalForegroundReader, type ForegroundRead } from './terminalForegroundRead'
import { killProcessTrees } from './terminalTreeKill'
import type { LiveShell } from './conptyHostReaper'
import {
  conoutWorkerStats,
  installConoutWorkerRelease,
  installExitTimeRecorder,
  installNoForkConsoleList,
  nativeExitAtMs
} from './nodePtyWindowsShim'
import { TerminalOutputFlow } from './terminalOutputFlow'

/**
 * Outcome of {@link TerminalService.createTerminal}. A failure carries its
 * reason as plain text for the renderer. It used to be `null` for every
 * failure, and the IPC handler — which cannot see the `'error'` event for a
 * terminal whose id it never learned — could only say "Failed to create
 * terminal".
 */
export type TerminalCreateResult =
  | { terminalId: string; shellKind: ShellKind }
  | { error: string }

/**
 * Win32 `CreateProcess` refuses a working directory over MAX_PATH whatever
 * the long-paths policy says; node-pty surfaces it as ENOENT. Only a shorter
 * path fixes it, so the message says that.
 */
export const TERMINAL_CWD_TOO_LONG_MESSAGE =
  "This folder's path is longer than Windows allows for a terminal (260 characters). Move the project to a shorter path."

/**
 * Diagnostics only (#305): set to `1` to skip the Windows tree kill on quit and window
 * close, so a process a terminal started is left for the quit helper
 * (`conptyHostReaper.ts`) to find. Lets a Windows tester force a leftover on purpose.
 * Honoured only after {@link TerminalService.allowDiagnostics} (dev builds and e2e,
 * `!app.isPackaged`); a packaged build ignores it silently, so a stray environment
 * variable cannot change quit cleanup. Logged as a warning when used.
 */
export const SKIP_TREE_KILL_ENV = 'ERFANA_DIAG_SKIP_TREE_KILL'

/** Returned by `createTerminal` once the app has started to quit (#305). */
export const TERMINAL_SHUTTING_DOWN_MESSAGE = 'The app is closing, so no new terminal can be opened.'

// Dynamic import for node-pty (optional dependency)
type NodePtyModule = typeof import('node-pty')
let pty: NodePtyModule | null = null
// Test override: allow injecting a mock pty module for unit tests
try {
  const injected = (globalThis as unknown as { __ERFANA_TEST_PTY__?: NodePtyModule }).__ERFANA_TEST_PTY__
  if (injected) {
    pty = injected as NodePtyModule
  }
} catch {
  // No test override available
}
// Kick off loading in background
void import('node-pty')
  .then((mod) => {
    // Keep a module that is already set (an injected test double, or one loaded by createTerminal)
    pty = pty ?? mod
  })
  .catch((error) => {
    logger.error('⚠️ node-pty not available', error instanceof Error ? error : undefined)
  })

/**
 * Terminal instance data
 */
interface TerminalInstance {
  id: string
  ptyProcess: IPty
  /** OS pid of the spawned PTY process; main-only, never sent over IPC (#216 §10). */
  pid?: number
  cwd: string
  title: string
  initializationComplete: boolean // Track whether terminal has finished init
  isClearing: boolean // Track clearing phase to prevent forwarding clear sequence
  clearFallbackTimeout?: NodeJS.Timeout // Safety timeout for clear confirmation
  markerTimeout?: NodeJS.Timeout // Safety timeout for a marker that never arrives
  /**
   * cmd.exe only: the bootstrap waits in `pause` after the marker so ConPTY
   * flushes the marker frame before `cls` runs. While this array exists the
   * shell is still paused: typed input is held here (a key would be swallowed by
   * `pause`). `releaseCmdPause` sends the release key; `finishCmdPause` sends the
   * held input when the clear handshake ends.
   */
  cmdPauseHold?: string[]
  /** cmd.exe only: the release key has been written (it is written once). */
  cmdKeySent?: boolean
  hasReceivedMarker: boolean // Track if marker was detected (prevents late data forwarding)
  /** Output that arrived after the marker line while the clear handshake was open; flushed in order once it ends. */
  pendingOutput: string
  /** Batches output to the renderer and pauses the PTY when the renderer falls behind. */
  output: TerminalOutputFlow
  webContentsId: number // Track owning webContents for cleanup on window close
  shellKind: ShellKind // Quoting flavour resolved at create time (#164)
  shellNames: ReadonlySet<string> // Names the idle shell shows as; see terminalForeground.ts
  spawnedAtMs: number // When node-pty returned; opens the start-up window of terminalForegroundRead.ts
  inputSeen?: boolean // Set by the first typed write (not an escape sequence); closes that start-up window
  lastOutputAtMs?: number // When the PTY last printed: the prompt send waits on it before Enter (terminal/promptSend.ts)
  exited: Promise<void> // Settles when node-pty reports the shell exit (#214)
  hasExited?: boolean // Set when node-pty reports the exit; the shell's pid may be reused after that (#296)
  killRequested?: boolean // A pty kill is under way or done; cleared again if it throws (#296)
  killRequestedAtMs?: number // First moment this service asked for the shell to end (tree or pty kill, #305)
}

/**
 * How long `dispose()` waits for killed shells to report their exit (#214).
 *
 * On Windows, node-pty reports a ConPTY shell's exit from a native thread that
 * calls back into JavaScript. If the app exits first, that callback lands while
 * Node is tearing down and V8 aborts the process ("Invoke in
 * DisallowJavascriptExecutionScope"). Waiting for the exit lets the callback run
 * while JavaScript is still allowed. Measured on Windows 11: 115–400 ms after
 * kill. Kept below the 2 s shutdown bound in `src/main/index.ts`.
 */
export const TERMINAL_EXIT_WAIT_MS = 1_500

/**
 * Longest `dispose()` may take (#296). `src/main/index.ts` gives all disposers
 * together 2 s before it exits the app, so this stays under that. The tree kill
 * wait, the node-pty kills and the exit wait all draw from it.
 */
export const TERMINAL_DISPOSE_BOUND_MS = 1_800

/** The exit wait never gets less than this, even when the kills used up the bound. */
export const TERMINAL_MIN_EXIT_WAIT_MS = 300

/**
 * How long a Windows batch (window close, quit) may spend in node-pty's own
 * kill (#296). Each call starts a helper process, so dozens in a row are slow.
 * The shells are already gone by then (their process trees were killed first),
 * so what is left over is deferred to later turns of the event loop instead of
 * blocking this one.
 */
export const TERMINAL_KILL_BUDGET_MS = 500

/** Most output kept while waiting for the bootstrap marker (64 KiB). */
export const MARKER_BUFFER_MAX_CHARS = 64 * 1024

/** How long to wait for the bootstrap marker before showing output anyway. */
const MARKER_TIMEOUT_MS = 10_000

/** Tail kept while still watching for a marker that arrives after the timeout. */
const LATE_MARKER_BUFFER_MAX_CHARS = 4096

/** Most post-marker output held while the clear handshake is open (64 KiB, newest kept). */
export const PENDING_OUTPUT_MAX_CHARS = 64 * 1024

const ESC = String.fromCharCode(0x1b)
const MARKER_LINE_END = new RegExp(`^(?:[ \\t]|${ESC}\\[[0-9;]*K)*\\r?\\n`)
const MARKER_LINE_END_PARTIAL = new RegExp(`^(?:[ \\t]|${ESC}\\[[0-9;]*K)*\\r?$`)

/** Cap on a cursor-forward move turned into spaces (a hostile `ESC[999999999C`). */
const MAX_CURSOR_FORWARD = 1024
const ST_CHAR = String.fromCharCode(0x9c)
const BEL_CHAR = String.fromCharCode(0x07)
// A complete OSC sequence: ESC ] body, ended by BEL, ESC \, the 0x9C string terminator, or
// (as xterm does) the start of another escape sequence
const OSC_SEQUENCE = new RegExp(`${ESC}\\][^${BEL_CHAR}${ESC}${ST_CHAR}]*(?:${BEL_CHAR}|${ESC}\\\\|${ST_CHAR}|(?=${ESC}))`, 'g')
const CSI_CURSOR_FORWARD = new RegExp(`${ESC}\\[([0-9]*)C`, 'g')
const CSI_CURSOR_POSITION = new RegExp(`${ESC}\\[[0-9;:]*[Hf]`, 'g')
const CSI_SEQUENCE = new RegExp(`${ESC}\\[[0-9;:?<=>]*[ -/]*[@-~]`, 'g')
// Charset selection and other short escapes: ESC ( B, ESC =, ESC 7, ESC M ...
const SHORT_ESCAPE = new RegExp(`${ESC}[ -/]*[0-~]`, 'g')

/**
 * Turns raw PTY output into plain lines for reading the cwd back. ConPTY
 * redraws the screen with VT sequences (title, modes, cursor moves) instead of
 * plain line breaks: a cursor move starts a new line, a cursor-forward move
 * becomes spaces, every other sequence is dropped.
 */
export function plainLinesForCwd(text: string): string[] {
  return text
    .replace(OSC_SEQUENCE, '')
    .replace(CSI_CURSOR_FORWARD, (_m, n: string) => ' '.repeat(Math.min(Number(n) || 1, MAX_CURSOR_FORWARD)))
    .replace(CSI_CURSOR_POSITION, '\n')
    .replace(CSI_SEQUENCE, '')
    .replace(SHORT_ESCAPE, '')
    .replaceAll(ST_CHAR, '')
    .split(/\r?\n|\r/)
    .filter((line) => line.trim() !== '')
}

/**
 * The buffer as the marker search should see it: same length (so indices still
 * match the raw buffer), complete OSC sequences blanked out, and everything
 * from an unterminated OSC on cut off. A marker inside a window title must not
 * match, and an open OSC means more data is needed first.
 */
export function markerSearchView(buffer: string): string {
  const view = buffer.replace(OSC_SEQUENCE, (m) => '\0'.repeat(m.length))
  const open = view.lastIndexOf(`${ESC}]`)
  return open === -1 ? view : view.slice(0, open)
}

/** True when a read-back cwd line looks like an absolute path for the platform. */
export function looksLikeCwd(candidate: string, windows: boolean): boolean {
  return windows ? /^(?:[A-Za-z]:\\|\\\\)/.test(candidate) : candidate.startsWith('/')
}

/**
 * Drops the rest of the marker's own line from output that follows the marker.
 *
 * The shell prints the marker followed by a line break. That break belongs to
 * the hidden handshake, anything after it is real output (a prompt can follow
 * within the same chunk). `pending` is true when the line break has not fully
 * arrived yet (the chunk ended on the marker, or on a lone `\r`), so the next
 * chunk must be given to this function again.
 */
export function stripMarkerLineEnd(text: string): { rest: string; pending: boolean } {
  // ConPTY pads a line with spaces or erase-to-end-of-line sequences before the break
  const eol = MARKER_LINE_END.exec(text)
  if (eol) return { rest: text.slice(eol[0].length), pending: false }
  if (MARKER_LINE_END_PARTIAL.test(text)) return { rest: '', pending: true }
  return { rest: text, pending: false }
}

/**
 * Cuts held output down to {@link PENDING_OUTPUT_MAX_CHARS}, keeping the newest.
 * The cut starts at the next line break so no line is half there, else after a
 * split surrogate pair, and resets the text style so a cut escape sequence
 * cannot leave the terminal coloured.
 */
export function cutHeldOutput(text: string): string {
  let tail = text.slice(-PENDING_OUTPUT_MAX_CHARS)
  const lineBreak = tail.indexOf('\n')
  if (lineBreak !== -1) {
    tail = tail.slice(lineBreak + 1)
  } else if (/^[\uDC00-\uDFFF]/.test(tail)) {
    tail = tail.slice(1)
  }
  return '\x1b[0m' + tail
}

/** Whether `pid` is still running. EPERM means it exists but is not ours to signal. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM'
  }
}

/**
 * Terminal configuration
 */
interface TerminalConfig {
  shell?: string
  cwd?: string
  env?: Record<string, string>
  cols?: number
  rows?: number
}

export class TerminalService extends EventEmitter {
  private terminals: Map<string, TerminalInstance> = new Map()
  private terminalCounter = 0
  /** Exits of killed shells not yet reported by node-pty; `dispose()` waits for them (#214). */
  private pendingExits = new Set<Promise<void>>()
  /** Window-close kill batches still running on Windows; `dispose()` waits for them (#296). */
  private pendingKills = new Set<Promise<void>>()
  /**
   * Shells whose exit node-pty has not reported yet, by terminal id, with the moment
   * node-pty returned the pid; handed to the quit helper (#305). Keyed by terminal, not
   * by pid, so a later shell that got a reused pid cannot be removed by an old exit.
   */
  private liveShells = new Map<string, { pid: number; spawnedAtMs: number; terminal: TerminalInstance }>()
  /** Set when `dispose()` starts: no terminal may be created after it (#305). */
  private shuttingDown = false
  /** Whether {@link SKIP_TREE_KILL_ENV} is honoured; off unless the app says so (#305). */
  private diagnosticsAllowed = false
  /** Foreground reads for `getActivity` and the browser send guard (025-FR-061). */
  private readonly foreground = new TerminalForegroundReader((id) => this.terminals.get(id))

  /**
   * @param fsExists - injected for `resolveWindowsShell()` testability;
   *                   defaults to `fs.existsSync`. The exported singleton at
   *                   the bottom of this file uses the default.
   */
  constructor(
    private readonly fsExists: (p: string) => boolean = existsSync
  ) {
    super()
  }

  /**
   * Check if node-pty is available and optionally check terminal initialization state
   */
  isAvailable(terminalId?: string): { available: boolean; initialized?: boolean } {
    const available = pty !== null

    // If terminalId is provided, also check initialization state
    if (terminalId) {
      const terminal = this.terminals.get(terminalId)
      return {
        available,
        initialized: terminal ? terminal.initializationComplete : false
      }
    }

    return { available }
  }

  /**
   * Clean environment variables before passing to PTY.
   *
   * Removes development/build-specific variables that leak into the terminal, and
   * the Claude Code nested-session markers. MUST be applied to the FULLY MERGED
   * environment (base + caller-supplied): the caller-supplied half arrives over
   * IPC, so filtering only the base would leave the guarantee bypassable.
   */
  private cleanEnvironment(
    baseEnv: NodeJS.ProcessEnv
  ): Record<string, string | undefined> {
    const filtered: Record<string, string | undefined> = {}

    // Development/build variables to exclude
    const excludePatterns = [
      /^NODE_ENV$/,
      /^ELECTRON_/,
      /^npm_/,
      /^INIT_CWD$/,
      /^VITE_/,
      /^FORCE_COLOR$/,
      /^COLORTERM$/, // Will be set explicitly in spawn options
      // Claude Code session markers. If Erfana itself was launched from inside a
      // Claude Code session (e.g. `npm run dev` started by the agent), these are
      // inherited; passing them into a spawned terminal makes a `claude` launched
      // there believe it is a NESTED/child session, which (per Claude Code
      // v2.1.170) silently suppresses transcript persistence — leaving the Claude
      // status bar with no usage to read. Strip them so an in-terminal `claude`
      // is always a clean top-level session. ANTHROPIC_* (e.g. API keys) are left
      // intact intentionally.
      /^CLAUDECODE$/,
      /^CLAUDE_CODE_/
    ]

    for (const [key, value] of Object.entries(baseEnv)) {
      if (!excludePatterns.some((pattern) => pattern.test(key))) {
        filtered[key] = value
      }
    }

    return filtered
  }

  /**
   * Create a new terminal instance.
   *
   * Returns the new terminal id alongside the resolved {@link ShellKind} so
   * the renderer can quote pasted paths correctly without a follow-up IPC
   * round-trip (#164 round-2 F#1). Returns `{ error }` if node-pty is
   * unavailable, the cwd fails validation, or the spawn throws — see
   * {@link TerminalCreateResult} for why the reason travels in the result.
   *
   * @param config - Terminal configuration
   * @param webContentsId - ID of the webContents that owns this terminal (for cleanup on window close)
   */
  async createTerminal(
    config: TerminalConfig = {},
    webContentsId?: number
  ): Promise<TerminalCreateResult> {
    if (!pty) {
      try {
        pty = await import('node-pty')
      } catch (e) {
        logger.error('❌ Cannot create terminal: node-pty not available', e instanceof Error ? e : undefined)
        return { error: 'Terminal support is not available (node-pty failed to load)' }
      }
    }

    // Checked after the only await: a shell started now would never be ended, and the
    // quit helper only knows terminals created before the quit moment (#305)
    if (this.shuttingDown) {
      logger.warn('Terminal not created: the app is shutting down')
      return { error: TERMINAL_SHUTTING_DOWN_MESSAGE }
    }

    // node-pty's Windows kill must not fork a helper (#296); see nodePtyWindowsShim.ts
    if (osPlatform() === 'win32') {
      installNoForkConsoleList()
      // When each shell's native exit fires: bounds what the quit helper may take as ours (#305)
      installExitTimeRecorder()
      // node-pty ends a terminal's conout worker thread only in kill(); a shell that ends
      // without kill() (the user typed `exit`) kept it until the app's teardown (#305)
      installConoutWorkerRelease()
    }

    const terminalId = `terminal-${++this.terminalCounter}`

    // Determine shell based on platform
    const shell = config.shell || this.getDefaultShell()
    const cwd = config.cwd || process.env.HOME || homedir()
    const cols = config.cols || 80
    const rows = config.rows || 24

    logger.info(`🔵 Creating terminal: ${terminalId}`)
    logger.info(`🔵 Shell: ${shell}`)
    logger.info(`🔵 CWD: ${redactPath(cwd)}`)
    logger.info(`🔵 Size: ${cols}x${rows}`)

    try {
      // Generate unique marker for CWD verification
      const marker = `__ERFANA_PWD_MARKER_${Date.now()}__`

      // Build bootstrap script that verifies CWD non-interactively, then execs into interactive shell
      // This prevents TTY echo of verification commands (no interactive input = no echo)
      let shellArgs: string[] | string = []
      // `shellKind` is recorded on the TerminalInstance AND returned to the
      // renderer via the create response so renderer-side path-quoting can
      // pick the right flavour per terminal (#164 round-2 F#1).
      let shellKind: ShellKind = 'posix'
      // The cmd.exe bootstrap carries no cwd: the shell starts in the validated, normalized path
      let spawnCwd = cwd
      // True for the cmd.exe bootstrap, which ends in `pause` (see CmdExeBootstrapBuilder)
      let cmdPauses = false

      if (osPlatform() === 'win32') {
        // Win32 CreateProcess hard-fails on a cwd over MAX_PATH and node-pty
        // reports a bare ENOENT. Found on a 320-char project path during the
        // v0.19.0 Windows verification; the renderer showed only "Failed to
        // create terminal". The length is logged, never the path.
        if (isWindowsLongPath(cwd)) {
          logger.error(`❌ Cannot create terminal ${terminalId}: cwd exceeds MAX_PATH (${cwd.length} chars)`)
          this.emit('error', { terminalId, error: TERMINAL_CWD_TOO_LONG_MESSAGE, webContentsId: webContentsId ?? -1 })
          return { error: TERMINAL_CWD_TOO_LONG_MESSAGE }
        }
        // Validate + normalize the cwd, then dispatch to a registered
        // WindowsBootstrapBuilder. See WindowsTerminalBootstrap.ts for the
        // strategy interface and the dispatch chain.
        const validation = validateWindowsCwd(cwd)
        if (!validation.ok) {
          logger.error(`❌ Cannot create terminal ${terminalId}: ${validation.reason}`)
          this.emit('error', { terminalId, error: validation.reason, webContentsId: webContentsId ?? -1 })
          return { error: validation.reason }
        }
        const winCwd = normalizeWindowsCwd(cwd)
        const { kind, shellKind: winShellKind, shellArgs: winShellArgs } = buildWindowsBootstrap({
          shell,
          cwd: winCwd,
          marker
        })
        logger.info(`🔵 Windows shell kind: ${kind} (quoting=${winShellKind})`)
        shellArgs = winShellArgs
        if (kind === 'cmd.exe') {
          spawnCwd = winCwd
          // Only a real cmd.exe sits in `pause`; the catch-all builder also takes unknown shells
          cmdPauses = isCmdExe(shell)
        }
        shellKind = winShellKind
      } else {
        // POSIX bootstrap. We use a single-quoted argument so `$`, backtick,
        // backslash and other shell metacharacters in the cwd are inert.
        // Inside a single-quoted POSIX string the only escape is the
        // canonical `'\''` form (close, escape, reopen) – portable across
        // sh / bash / zsh / dash. `\r\n` would still break the script, so
        // those are rejected up-front.
        if (/[\r\n]/.test(cwd)) {
          const reason = 'cwd contains unsupported newline character'
          logger.error(`❌ Cannot create terminal ${terminalId}: ${reason}`)
          this.emit('error', { terminalId, error: reason, webContentsId: webContentsId ?? -1 })
          return { error: reason }
        }
        const posixEscapedCwd = cwd.replace(/'/g, "'\\''")
        // E2E fast-shell mode: exec into /bin/sh -i instead of the user's
        // login interactive $SHELL. The user's $SHELL (e.g. zsh) sources
        // .zshenv / .zprofile / .zshrc / .zlogin on a login interactive
        // start, which can take seconds with a heavy framework (oh-my-zsh,
        // async plugins). For deterministic E2E timing we use /bin/sh,
        // which reads no user rc files and starts in well under 50 ms.
        // Production (and any run without the env var) is unchanged.
        // See docs/known-issues.md § "E2E terminal-driven tests sensitive
        // to user's shell init speed".
        const innerShellCmd =
          process.env.ERFANA_E2E_FAST_SHELL === '1'
            ? 'exec /bin/sh -i'
            : `exec -l "$SHELL" -i`
        const bootstrapScript = [
          `cd '${posixEscapedCwd}'`,    // Change to target directory (literal)
          'pwd',                          // Print working directory (for verification)
          `echo ${marker}`,               // Print marker (triggers clear handshake)
          innerShellCmd                   // Exec into interactive shell (replaces process)
        ].join('; ')
        shellArgs.push('-c', bootstrapScript)
      }

      // Clean the MERGED environment, not just `process.env`. `config.env` arrives
      // from the `terminal:create` IPC payload, so cleaning the base first and
      // merging afterwards let a caller re-add the very names the exclusion list
      // exists to remove — defeating the documented guarantee that an in-terminal
      // `claude` runs as a clean top-level session. The explicit keys below are
      // applied after cleaning because `COLORTERM` is itself on the exclusion list.
      const spawnEnv: Record<string, string | undefined> = {
        ...this.cleanEnvironment({ ...process.env, ...config.env }),
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        // Set traditional prompt: username directory $
        // %n = username, %~ = current directory (~ for home)
        // cmd.exe also reads PROMPT and would show these codes literally, so it
        // keeps its own (default $P$G) prompt.
        ...(shellKind === 'cmd' ? {} : { PROMPT: '%n %~ $ ' }),
        PS1: '%n %~ $ ',
        // No macOS "Restored session" message; a SHELL main can name for the bootstrap's exec (terminalForeground.ts)
        SHELL_SESSIONS_DISABLE: '1',
        ...bootstrapShellEnv(shell, config.env?.SHELL ?? process.env.SHELL, osPlatform())
      }

      // Spawn PTY process with bootstrap script
      // Taken BEFORE the spawn: the shell cannot be older than this (quit helper, #305)
      const spawnStartedAtMs = Date.now()
      const ptyProcess = pty.spawn(shell, shellArgs, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: spawnCwd,
        env: spawnEnv
      })

      // Output to the renderer is batched; on POSIX the PTY is also paused while
      // the renderer is far behind. Not on Windows: node-pty 1.1.0 implements
      // pause() there by pausing the socket fed from the ConPTY output pipe, and
      // its clean-up is driven by that socket's data events. After the shell
      // exits it destroys the socket a fixed time after the last data event
      // (`_$onProcessExit`, `_flushDataAndCleanUp`), which would drop output a
      // pause still holds, and the conpty.dll kill path disposes the pipe reader
      // only on the next data event. A pause there could lose output or hold up
      // the exit the quit sequence waits for (#214, #296), so Windows terminals
      // are only batched.
      const flowControl = osPlatform() !== 'win32'
      const ptyPid = ptyProcess.pid
      const output = new TerminalOutputFlow({
        emit: (data) => this.emit('data', { terminalId, data, webContentsId: webContentsId ?? -1 }),
        ...(flowControl && {
          pause: () => ptyProcess.pause(),
          resume: () => ptyProcess.resume(),
          isAlive: () => typeof ptyPid !== 'number' || isProcessAlive(ptyPid)
        })
      })

      let markExited: () => void = () => {}
      const exited = new Promise<void>((resolve) => {
        markExited = resolve
      })

      // Store terminal instance
      const terminal: TerminalInstance = {
        id: terminalId,
        ptyProcess,
        // Record the PTY pid for the Claude status detector (#216). Looked up
        // main-side via getPid(); never returned to or supplied by the renderer.
        pid: ptyProcess.pid,
        cwd,
        title: `Terminal ${this.terminalCounter}`,
        initializationComplete: false, // Will be set to true after cwd verification
        isClearing: false, // Will be set to true during terminal clear phase
        hasReceivedMarker: false, // Will be set to true when marker is detected
        cmdPauseHold: cmdPauses ? [] : undefined,
        pendingOutput: '',
        output,
        // Track owning webContents for cleanup on window close (issue #59)
        // Sentinel value -1 means "no owner" - terminals with -1 won't be cleaned up
        // during window destruction (used in tests and manual terminal creation)
        webContentsId: webContentsId ?? -1,
        spawnedAtMs: spawnStartedAtMs,
        shellKind,
        // The shell the bootstrap exec'd into: SHELL as the PTY got it (`bootstrapShellEnv`)
        shellNames: shellProcessNames(shell, spawnEnv.SHELL, process.env.ERFANA_E2E_FAST_SHELL === '1'),
        exited
      }

      this.terminals.set(terminalId, terminal)
      const shellPid = terminal.pid
      if (typeof shellPid === 'number' && Number.isSafeInteger(shellPid) && shellPid > 0) {
        this.liveShells.set(terminalId, { pid: shellPid, spawnedAtMs: spawnStartedAtMs, terminal })
      }

      // Marker detection: buffer data until we see the marker from bootstrap script
      let markerBuffer = ''
      let markerDetected = false
      // Set when the missing-marker timeout fired: output is already flowing, but a
      // late marker still runs the normal clear handshake
      let markerTimedOut = false
      // True while the line break that ends the marker line has not been seen yet
      let markerLineEndPending = false
      // Set by the detector for the chunk that held the marker, so the forwarder
      // does not process that chunk a second time
      let markerChunkHandled = false
      const markerDetector = (data: string) => {
        if (markerDetected) return
        markerBuffer += data
        // Output before the marker is bounded: keep the tail (the marker and the
        // line before it are at the end)
        const bufferCap = markerTimedOut ? LATE_MARKER_BUFFER_MAX_CHARS : MARKER_BUFFER_MAX_CHARS
        if (markerBuffer.length > bufferCap) {
          markerBuffer = markerBuffer.slice(-bufferCap)
        }
        const isWindows = osPlatform() === 'win32'
        const markerAt = (isWindows ? markerSearchView(markerBuffer) : markerBuffer).indexOf(marker)
        if (markerAt !== -1) {
          markerDetected = true
          markerChunkHandled = true
          const pendingMarkerTimer = this.terminals.get(terminalId)
          if (pendingMarkerTimer?.markerTimeout) {
            clearTimeout(pendingMarkerTimer.markerTimeout)
            pendingMarkerTimer.markerTimeout = undefined
          }

          // Parse PWD from output (line before marker). ConPTY output carries VT
          // sequences, so it is flattened first (Windows only). The line is only
          // trusted when it looks like a path: a wrapped long cwd reads back as
          // its tail and a stray escape must not leave junk in `terminal.cwd`.
          const beforeMarker = markerBuffer.slice(0, markerAt + marker.length)
          const lines = isWindows
            ? plainLinesForCwd(beforeMarker)
            : beforeMarker.split(/\r?\n/).filter(Boolean)
          const markerIdx = lines.findIndex((l) => l.includes(marker))
          if (markerIdx > 0) {
            const detectedCwd = lines[markerIdx - 1].trim()
            if (detectedCwd && looksLikeCwd(detectedCwd, isWindows)) {
              const term = this.terminals.get(terminalId)
              if (term) term.cwd = detectedCwd
            }
          }

          // Trigger clear handshake
          logger.info(`[MARKER DETECTED] Terminal ${terminalId} - emitting clearTerminal event`)
          const term = this.terminals.get(terminalId)
          if (term) {
            logger.info(`[MARKER DETECTED] Setting hasReceivedMarker=true, isClearing=true`)
            term.hasReceivedMarker = true
            term.isClearing = true
            // Output after the marker is held (isClearing) until the renderer
            // confirms its clear, so releasing the cmd pause here is safe: the
            // `cls` frame and the prompt reach the screen after the clear.
            this.releaseCmdPause(term)

            // Output that followed the marker in the same chunk (a fast shell can
            // draw its prompt right behind it) is real: hold it until the clear
            // has been applied instead of discarding it.
            const afterMarker = stripMarkerLineEnd(markerBuffer.slice(markerAt + marker.length))
            markerLineEndPending = afterMarker.pending
            this.queuePendingOutput(term, afterMarker.rest, marker)

            this.emit('clearTerminal', { terminalId, webContentsId: webContentsId ?? -1 })
            markerBuffer = ''

            // Safety fallback: if renderer doesn't respond in 3 seconds, enable anyway
            term.clearFallbackTimeout = setTimeout(() => {
              const t = this.terminals.get(terminalId)
              if (t && t.isClearing) {
                logger.warn(`⚠️ Terminal ${terminalId} clear confirmation timeout, forcing enable`)
                t.isClearing = false
                t.initializationComplete = true
                t.clearFallbackTimeout = undefined
                this.flushPendingOutput(t)
                this.finishCmdPause(t)
              }
            }, 3000)
          }
        }
      }
      ptyProcess.onData(markerDetector)

      // Safety net: a bootstrap that fails (bad cwd, shell quirk) never prints
      // the marker, and output stays suppressed for the whole life of the shell.
      // After a grace period, give up on the handshake and show what arrived.
      terminal.markerTimeout = setTimeout(() => {
        const t = this.terminals.get(terminalId)
        if (!t) return
        t.markerTimeout = undefined
        if (markerDetected || t.hasReceivedMarker) return
        // Lengths and counts only – PTY output is user content.
        logger.warn(
          `⚠️ Terminal ${terminalId} marker not seen after ${MARKER_TIMEOUT_MS}ms, forcing output on (buffered ${markerBuffer.length} chars, ${markerBuffer.split(/\r?\n/).length} lines)`
        )
        // Keep watching: a slow shell may still print the marker. Then the normal
        // clear handshake runs and the cwd is updated from the reported line.
        markerTimedOut = true
        t.hasReceivedMarker = true
        t.isClearing = false
        t.initializationComplete = true
        // cmd would otherwise wait in `pause` forever; input typed meanwhile goes out too
        this.finishCmdPause(t)
        if (markerBuffer) t.output.push(markerBuffer)
        markerBuffer = markerBuffer.slice(-LATE_MARKER_BUFFER_MAX_CHARS)
      }, MARKER_TIMEOUT_MS)

      // Forward PTY output to renderer (only after initialization).
      // These log lines fire on every PTY data chunk and are pure debug
      // instrumentation – kept at `debug` level so production logs are
      // not flooded but they are still available when chasing handshake
      // regressions.
      ptyProcess.onData((data: string) => {
        const term = this.terminals.get(terminalId)
        if (term) term.lastOutputAtMs = Date.now()
        // Steady state, checked first so a flood builds no log strings per chunk
        if (
          term?.initializationComplete &&
          !term.isClearing &&
          term.hasReceivedMarker &&
          !markerChunkHandled &&
          !markerLineEndPending
        ) {
          term.output.push(data)
          return
        }
        // Length only – PTY output is user content and must never reach the log file.
        // `logger.debug` drops the call below the configured level.
        logger.debug(`[PRIMARY onData] term=${!!term}, init=${term?.initializationComplete}, clearing=${term?.isClearing}, marker=${term?.hasReceivedMarker}, length=${data.length}`)

        // Output before the marker is bootstrap noise and is dropped. The chunk
        // that held the marker was already split by the detector.
        if (!term || !term.hasReceivedMarker) {
          logger.debug(`[PRIMARY onData] BLOCKING data`)
          return
        }
        if (markerChunkHandled) {
          markerChunkHandled = false
          return
        }

        let output = data
        if (markerLineEndPending) {
          const stripped = stripMarkerLineEnd(output)
          markerLineEndPending = stripped.pending
          output = stripped.rest
        }
        if (!output) return

        if (term.initializationComplete && !term.isClearing) {
          logger.debug(`[PRIMARY onData] FORWARDING data`)
          term.output.push(output)
        } else {
          // Clear handshake still open: keep it, in order, for the flush.
          logger.debug(`[PRIMARY onData] QUEUEING data`)
          this.queuePendingOutput(term, output, marker)
        }
      })

      // Handle PTY exit
      ptyProcess.onExit((event: { exitCode: number; signal?: number }) => {
        logger.info(`🏁 Terminal ${terminalId} exited`, event)
        markExited()
        terminal.hasExited = true
        this.liveShells.delete(terminalId)
        // A shell that fails during the handshake still said why: show it before the exit
        if (terminal.clearFallbackTimeout) {
          clearTimeout(terminal.clearFallbackTimeout)
          terminal.clearFallbackTimeout = undefined
        }
        if (terminal.markerTimeout) {
          clearTimeout(terminal.markerTimeout)
          terminal.markerTimeout = undefined
        }
        terminal.isClearing = false
        terminal.initializationComplete = true
        this.flushPendingOutput(terminal)
        // Everything the shell printed reaches the renderer before its exit does
        terminal.output.dispose()
        this.emit('exit', { terminalId, exitCode: event.exitCode, signal: event.signal, webContentsId: webContentsId ?? -1 })
        this.terminals.delete(terminalId)
      })

      logger.info(`✅ Terminal ${terminalId} created (bootstrap pattern - no interactive echo)`)
      return { terminalId, shellKind }
    } catch (error) {
      logger.error(`❌ Failed to create terminal`, error instanceof Error ? error : undefined)
      const message = error instanceof Error ? error.message : String(error)
      this.emit('error', { terminalId, error: message, webContentsId: webContentsId ?? -1 })
      return { error: message }
    }
  }


  /** Holds post-marker output while the clear handshake is open (bounded, newest kept). */
  private queuePendingOutput(terminal: TerminalInstance, output: string, marker: string): void {
    if (!output) return
    let merged = terminal.pendingOutput + output
    // A marker that shows up again (a console redraw) means the screen was redrawn
    // from there: only what follows it is new.
    const markerAt = merged.lastIndexOf(marker)
    if (markerAt !== -1) merged = stripMarkerLineEnd(merged.slice(markerAt + marker.length)).rest
    if (merged.length > PENDING_OUTPUT_MAX_CHARS) merged = cutHeldOutput(merged)
    terminal.pendingOutput = merged
  }

  /** Forwards held output, in order, once the handshake has ended. */
  private flushPendingOutput(terminal: TerminalInstance): void {
    const data = terminal.pendingOutput
    if (!data) return
    terminal.pendingOutput = ''
    // The prompt held back during start-up is shown at once, not a tick later
    terminal.output.push(data)
    terminal.output.flush()
  }

  /**
   * The renderer has parsed `chars` more characters of a terminal's output
   * (`terminal:ackOutput`). An unknown id is ignored.
   */
  ackOutput(terminalId: string, chars: number): void {
    this.terminals.get(terminalId)?.output.ack(chars)
  }

  /**
   * Called by renderer after clear sequence is processed
   * Enables normal terminal output
   */
  markInitializationComplete(terminalId: string): void {
    const terminal = this.terminals.get(terminalId)
    if (terminal) {
      logger.info(`✅ Terminal ${terminalId} initialization complete (clear confirmed)`)

      this.clearHandshakeTimers(terminal)
      terminal.isClearing = false
      terminal.initializationComplete = true
      this.flushPendingOutput(terminal)
      // The marker timer was the backstop that releases the cmd pause; with it
      // cleared, release here so input is never held forever
      this.finishCmdPause(terminal)

      // No newline here: '\r' would flush init echoes; the screen stays clean until the user types
    }
  }

  /**
   * Write data to terminal (synchronous, fire-and-forget)
   * Returns true if write was initiated successfully, false otherwise
   */
  write(terminalId: string, data: string): boolean {
    const terminal = this.terminals.get(terminalId)

    if (!terminal) {
      logger.error(`❌ Terminal ${terminalId} not found`)
      return false
    }
    if (!data.startsWith('\x1b')) terminal.inputSeen = true // xterm's own replies are escape sequences

    // cmd.exe is still waiting in `pause`: a typed key would be swallowed by it
    if (terminal.cmdPauseHold) {
      terminal.cmdPauseHold.push(data)
      return true
    }

    try {
      // Synchronous: the PTY buffers the write itself
      terminal.ptyProcess.write(data)
      return true
    } catch (error) {
      // Suppress EPIPE errors - terminal may have closed
      const code = (error as { code?: unknown }).code
      if (code === 'EPIPE') {
        logger.info(`ℹ️ Terminal ${terminalId} PTY closed (terminal likely exited)`)
        // Clean up the closed terminal
        this.clearHandshakeTimers(terminal)
        this.terminals.delete(terminalId)
        terminal.output.dispose()
        this.emit('exit', { terminalId, exitCode: 0, webContentsId: terminal.webContentsId })
        return false
      }

      logger.error(`❌ Failed to write to terminal ${terminalId}`, error instanceof Error ? error : undefined)
      const message = error instanceof Error ? error.message : String(error)
      this.emit('error', { terminalId, error: message, webContentsId: terminal.webContentsId })
      return false
    }
  }

  /**
   * cmd.exe only: end the bootstrap's `pause` with a carriage return. The input
   * typed meanwhile stays held until `finishCmdPause`. A no-op for every other
   * shell and once released (a late marker after the timeout must not send a
   * second key).
   */
  private releaseCmdPause(terminal: TerminalInstance): void {
    if (!terminal.cmdPauseHold || terminal.cmdKeySent) return
    terminal.cmdKeySent = true
    try {
      terminal.ptyProcess.write('\r')
    } catch (error) {
      logger.warn(
        `⚠️ Terminal ${terminal.id} could not release the cmd pause`,
        error instanceof Error ? { error: error.message } : undefined
      )
    }
  }

  /**
   * cmd.exe only: end the pause hold when the clear handshake ends (renderer
   * confirmation or a fallback timer). Sends the key if it was not sent yet,
   * then the input typed meanwhile, in order. Sending it only now keeps a held
   * Ctrl+C from landing on `cls & echo on` right behind the key.
   */
  private finishCmdPause(terminal: TerminalInstance): void {
    this.releaseCmdPause(terminal)
    const held = terminal.cmdPauseHold
    if (!held) return
    terminal.cmdPauseHold = undefined
    try {
      for (const data of held) terminal.ptyProcess.write(data)
    } catch (error) {
      logger.warn(
        `⚠️ Terminal ${terminal.id} could not send held input`,
        error instanceof Error ? { error: error.message } : undefined
      )
    }
  }

  /** Clear the clear-confirmation and missing-marker timers of a terminal. */
  private clearHandshakeTimers(terminal: TerminalInstance): void {
    if (terminal.clearFallbackTimeout) {
      clearTimeout(terminal.clearFallbackTimeout)
      terminal.clearFallbackTimeout = undefined
    }
    if (terminal.markerTimeout) {
      clearTimeout(terminal.markerTimeout)
      terminal.markerTimeout = undefined
    }
  }

  /**
   * Resize terminal
   */
  resize(terminalId: string, cols: number, rows: number): boolean {
    const terminal = this.terminals.get(terminalId)

    if (!terminal) {
      // Benign race: renderer's fit addon flushes a resize after the tab closed.
      logger.debug(`Terminal ${terminalId} not found for resize (likely exited)`)
      return false
    }

    try {
      terminal.ptyProcess.resize(cols, rows)
      logger.info(`📏 Terminal ${terminalId} resized to ${cols}x${rows}`)
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)

      // Windows-specific: node-pty's WindowsTerminal.resize() defers via
      // _deferNoArgs, so a resize can fire after the pty has already exited
      // (e.g. user typed `exit`, onExit hasn't propagated yet). Treat as a
      // benign race — drop the dead terminal and return silently instead of
      // emitting an 'error' event the renderer would surface.
      if (message.includes('already exited')) {
        logger.debug(`Terminal ${terminalId} resize ignored (pty already exited)`)
        this.clearHandshakeTimers(terminal)
        this.terminals.delete(terminalId)
        terminal.output.dispose()
        return false
      }

      logger.error(`❌ Failed to resize terminal ${terminalId}`, error instanceof Error ? error : undefined)
      this.emit('error', { terminalId, error: message, webContentsId: terminal.webContentsId })
      return false
    }
  }

  /**
   * Kill terminal
   */
  killTerminal(terminalId: string): boolean {
    const terminal = this.terminals.get(terminalId)

    if (!terminal) {
      logger.error(`❌ Terminal ${terminalId} not found`)
      return false
    }

    // Clear fallback timeout to prevent timer leak (issue #59)
    try {
      if (terminal.clearFallbackTimeout) {
        clearTimeout(terminal.clearFallbackTimeout)
        terminal.clearFallbackTimeout = undefined
      }
      if (terminal.markerTimeout) {
        clearTimeout(terminal.markerTimeout)
        terminal.markerTimeout = undefined
      }
    } catch (error) {
      logger.warn(`⚠️  Failed to clear fallback timeout for terminal ${terminalId}`, error instanceof Error ? { error: error.message } : undefined)
      // Continue with kill anyway - don't let timeout error prevent cleanup
    }

    try {
      // Send what is queued and lift a pause first: a paused shell would not see
      // its hang-up, and node-pty would not report its exit
      terminal.output.release()
      this.ptyKill(terminal)
      terminal.output.dispose()
      this.terminals.delete(terminalId)
      this.trackExit(terminal)
      logger.info(`🛑 Terminal ${terminalId} killed`)
      return true
    } catch (error) {
      // Suppress EPIPE and ESRCH errors - process may already be dead
      const code = (error as { code?: unknown }).code
      if (code === 'EPIPE' || code === 'ESRCH') {
        logger.info(`ℹ️ Terminal ${terminalId} process already terminated`)
        terminal.output.dispose()
        this.terminals.delete(terminalId)
        this.trackExit(terminal)
        return true
      }

      logger.error(`❌ Failed to kill terminal ${terminalId}`, error instanceof Error ? error : undefined)
      const message = error instanceof Error ? error.message : String(error)
      this.emit('error', { terminalId, error: message, webContentsId: terminal.webContentsId })
      return false
    }
  }

  /** Terminal info, or `null` for an unknown id. */
  getTerminalInfo(terminalId: string): { id: string; cwd: string; title: string } | null {
    const terminal = this.terminals.get(terminalId)
    return terminal ? { id: terminal.id, cwd: terminal.cwd, title: terminal.title } : null
  }

  /**
   * The `webContents` that created a terminal, or `undefined` for an unknown
   * id. `-1` means the terminal has no owner (created without a sender).
   */
  getOwner(terminalId: string): number | undefined {
    return this.terminals.get(terminalId)?.webContentsId
  }

  /** Whether a program other than the shell is in front; `known: false` on Windows. `null` for an unknown id. */
  getActivity(terminalId: string): { busy: boolean; known: boolean } | null {
    return this.foreground.activity(terminalId)
  }

  /** {@link getActivity} for the restart prompt: on Windows it looks at the process list, waiting at most 3 s (#382). Never rejects. */
  getActivityNow(terminalId: string): Promise<{ busy: boolean; known: boolean } | null> {
    return this.foreground.activityNow(terminalId)
  }

  /** The terminal's foreground for display (025-FR-061); never waits. `null` for an unknown id. */
  getForeground(terminalId: string): ForegroundRead | null {
    return this.foreground.read(terminalId)
  }

  /** The terminal's foreground at send; on Windows waits at most 3 s for a new snapshot. Never rejects. */
  getForegroundAtSend(terminalId: string): Promise<ForegroundRead | null> {
    return this.foreground.readAtSend(terminalId)
  }

  /** For the prompt send (terminal/promptSend.ts): when the PTY last printed, and whether the start-up window is open. */
  lastOutputAt = (terminalId: string): number | undefined => this.terminals.get(terminalId)?.lastOutputAtMs
  isStartingUp = (terminalId: string): boolean => this.foreground.startingUpFor(terminalId)

  /**
   * Get the OS pid of a terminal's PTY process.
   *
   * Main-only accessor for the Claude Code status detector (#216): the pid keys
   * the per-OS process-tree walk and is NEVER sent to or supplied by the
   * renderer (security remediation §10).
   *
   * @returns the pid, or `undefined` for an unknown terminal id.
   */
  getPid(terminalId: string): number | undefined {
    return this.terminals.get(terminalId)?.pid
  }

  /**
   * Every shell started by this service whose exit has not been reported, including
   * shells already detached by a window close, with its spawn time (#305). Main-only:
   * read once at quit for the quit helper (`conptyHostReaper.ts`), never sent anywhere.
   */
  getLiveShells(): LiveShell[] {
    return [...this.liveShells.values()].map(({ pid, spawnedAtMs, terminal }) => {
      // The shell is not known to hold its pid after we asked it to end, or after its
      // native exit fired (node-pty reports that to JavaScript only later)
      const ends = [terminal.killRequestedAtMs, nativeExitAtMs(terminal.ptyProcess)].filter(
        (t): t is number => typeof t === 'number'
      )
      return ends.length > 0 ? { pid, spawnedAtMs, endBeforeMs: Math.min(...ends) } : { pid, spawnedAtMs }
    })
  }

  /**
   * Lets {@link SKIP_TREE_KILL_ENV} take effect. `src/main/index.ts` passes
   * `!app.isPackaged`, so only dev builds and e2e honour it (#305).
   */
  allowDiagnostics(allowed: boolean): void {
    this.diagnosticsAllowed = allowed
  }

  /**
   * Whether {@link SKIP_TREE_KILL_ENV} is in effect: allowed, and set to `1`. The quit
   * helper is told, so it does not report a quit it could not check as clean (#305).
   */
  treeKillSkipped(): boolean {
    return this.diagnosticsAllowed && process.env[SKIP_TREE_KILL_ENV] === '1'
  }

  /**
   * Refuses every later `createTerminal` (#305). Called at the quit moment, before the
   * quit helper reads {@link getLiveShells}, so the helper's list is complete and
   * no console host appears after the moment it records. `dispose()` calls it too.
   */
  beginShutdown(): void {
    this.shuttingDown = true
  }

  /**
   * List all terminals
   */
  listTerminals(): Array<{ id: string; title: string }> {
    return Array.from(this.terminals.values()).map((t) => ({
      id: t.id,
      title: t.title
    }))
  }

  /**
   * Cleanup all terminals, then wait (bounded by `TERMINAL_EXIT_WAIT_MS`) until
   * node-pty has reported every killed shell's exit – including shells killed
   * earlier by `killTerminal` or a window close – so its native exit callback
   * cannot run after the app starts to exit (#214).
   */
  async dispose(): Promise<void> {
    logger.info('🛑 Disposing TerminalService...')
    this.beginShutdown()
    const deadline = Date.now() + TERMINAL_DISPOSE_BOUND_MS

    const shells = this.detachTerminals([...this.terminals.keys()])
    // Shells already being ended by a window close are awaited too, within the bound
    const killing = Promise.all([this.endShells(shells), ...this.pendingKills])
    await this.settleWithin(killing, deadline - TERMINAL_MIN_EXIT_WAIT_MS - Date.now())

    await this.waitForPendingExits(
      Math.max(TERMINAL_MIN_EXIT_WAIT_MS, Math.min(TERMINAL_EXIT_WAIT_MS, deadline - Date.now()))
    )
    // Counts only: lets a Windows quit log show the conout workers were ended (#305)
    if (osPlatform() === 'win32') logger.info('Conout workers released before quit', conoutWorkerStats())
    logger.info('✅ TerminalService disposed')
  }

  /**
   * Takes terminals out of the map (their owner is gone or the app is quitting):
   * clears their timers and remembers their exit for `dispose()`.
   */
  private detachTerminals(terminalIds: string[]): TerminalInstance[] {
    const detached: TerminalInstance[] = []
    for (const terminalId of terminalIds) {
      const terminal = this.terminals.get(terminalId)
      if (!terminal) continue
      if (terminal.clearFallbackTimeout) {
        clearTimeout(terminal.clearFallbackTimeout)
        terminal.clearFallbackTimeout = undefined
      }
      if (terminal.markerTimeout) {
        clearTimeout(terminal.markerTimeout)
        terminal.markerTimeout = undefined
      }
      // The owner is gone or the app is quitting: never leave a shell paused
      terminal.output.dispose()
      this.terminals.delete(terminalId)
      this.trackExit(terminal)
      detached.push(terminal)
    }
    return detached
  }

  /**
   * Ends a batch of shells for app quit or window close – the only places that
   * kill process trees (#296). One tab closed or restarted goes through
   * `killTerminal` instead and ends only the shell, so programs the user started
   * keep running.
   *
   * On Windows the trees of all still-running shells are killed first, in one
   * `taskkill` that is awaited for a short time while the shells are alive (a
   * pid freed by the shell's exit could be looked up wrongly). Then node-pty's
   * own kill releases the pty handles, for as long as the budget lasts; the
   * rest run on later turns of the event loop. Off Windows this is just the
   * pty kill.
   */
  private async endShells(shells: TerminalInstance[]): Promise<void> {
    const win32 = osPlatform() === 'win32'
    if (win32 && this.treeKillSkipped()) {
      logger.warn(`Tree kill skipped: ${SKIP_TREE_KILL_ENV}=1 (diagnostics only)`)
    } else if (win32) {
      const now = Date.now()
      for (const t of shells) t.killRequestedAtMs ??= now
      await killProcessTrees(shells.filter((t) => !t.hasExited).map((t) => t.pid))
    }
    const startedAt = Date.now()
    for (const terminal of shells) {
      if (terminal.hasExited) continue
      if (win32 && Date.now() - startedAt >= TERMINAL_KILL_BUDGET_MS) {
        setImmediate(() => this.ptyKillQuietly(terminal))
      } else {
        this.ptyKillQuietly(terminal)
      }
    }
  }

  /** node-pty's kill, once per terminal. A kill that throws can be tried again. */
  private ptyKill(terminal: TerminalInstance): void {
    if (terminal.killRequested) return
    terminal.killRequested = true
    terminal.killRequestedAtMs ??= Date.now()
    try {
      // Safety net only. In node-pty 1.1.0 WindowsTerminal.kill() returns undefined,
      // so this branch never runs there; the #296 error box is prevented by the
      // shim in nodePtyWindowsShim.ts. If a later node-pty returns a promise from
      // kill(), its rejection is contained here rather than becoming an unhandled one.
      const result: unknown = terminal.ptyProcess.kill()
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch((error: unknown) => {
          logger.warn(`Terminal ${terminal.id} kill rejected`, {
            error: error instanceof Error ? error.message : String(error)
          })
        })
      }
    } catch (error) {
      terminal.killRequested = false
      throw error
    }
  }

  private ptyKillQuietly(terminal: TerminalInstance): void {
    try {
      this.ptyKill(terminal)
      logger.info(`✅ Terminal ${terminal.id} cleaned up`)
    } catch (error) {
      // Suppress EPIPE and ESRCH errors during cleanup
      const code = (error as { code?: unknown }).code
      if (code === 'EPIPE' || code === 'ESRCH') {
        logger.info(`ℹ️ Terminal ${terminal.id} already terminated`)
      } else {
        logger.error(`❌ Failed to cleanup terminal ${terminal.id}`, error instanceof Error ? error : undefined)
      }
    }
  }

  /** Waits for `work` for at most `ms`; never rejects. */
  private async settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, ms))
    })
    await Promise.race([work.then(() => undefined, () => undefined), timedOut])
    clearTimeout(timer)
  }

  /** Remember a killed shell until node-pty reports its exit (#214). */
  private trackExit(terminal: TerminalInstance): void {
    const exited = terminal.exited
    this.pendingExits.add(exited)
    void exited.then(() => this.pendingExits.delete(exited))
  }

  private async waitForPendingExits(waitMs: number = TERMINAL_EXIT_WAIT_MS): Promise<void> {
    if (this.pendingExits.size === 0) return
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), waitMs)
    })
    const allExited = Promise.all(this.pendingExits).then(() => false)
    const didTimeOut = await Promise.race([allExited, timedOut])
    clearTimeout(timer)
    if (didTimeOut) {
      logger.warn(`⚠️ ${this.pendingExits.size} terminal(s) did not report exit within ${waitMs}ms`)
    }
  }

  /**
   * Cleanup all terminals owned by a specific webContents.
   * Called when webContents is destroyed (window close or dev refresh).
   *
   * @param webContentsId - The ID of the destroyed webContents
   * @remarks
   * - Terminals with webContentsId=-1 (no owner) are not affected
   * - Synchronous operation - safe to call from event handlers
   * @see Issue #59 - App enters broken state after window close
   */
  cleanupForWebContentsId(webContentsId: number): void {
    logger.info(`🧹 Cleaning up terminals for webContents ${webContentsId}`)
    const terminalsToKill: string[] = []

    for (const [terminalId, terminal] of this.terminals.entries()) {
      if (terminal.webContentsId === webContentsId) {
        terminalsToKill.push(terminalId)
      }
    }

    if (osPlatform() === 'win32') {
      // The window is gone: end the shells and what they started (#296)
      const batch = this.endShells(this.detachTerminals(terminalsToKill))
      this.pendingKills.add(batch)
      void batch
        .catch((error) => {
          logger.error('Failed to end terminals of a closed window', error instanceof Error ? error : undefined)
        })
        .finally(() => this.pendingKills.delete(batch))
    } else {
      for (const terminalId of terminalsToKill) {
        // Check if terminal still exists - it may have exited naturally between collection and kill
        if (!this.terminals.has(terminalId)) {
          continue
        }
        this.killTerminal(terminalId)
      }
    }

    logger.info(`✅ Cleaned up ${terminalsToKill.length} terminals for webContents ${webContentsId}`)
  }

  /**
   * Get default shell based on platform.
   *
   * Windows resolution order (never returns a bare command name):
   *   1. $SHELL (set by WSL / Git Bash / user override) – if it exists on disk
   *   2. PowerShell 7+ (`pwsh.exe`) under Program Files
   *   3. Windows PowerShell 5.1 absolute path under %SystemRoot%
   *   4. %COMSPEC% / absolute cmd.exe path
   */
  private getDefaultShell(): string {
    const platform = osPlatform()

    if (platform === 'win32') {
      return this.resolveWindowsShell()
    } else if (platform === 'darwin') {
      // macOS: prefer zsh (default since Catalina), fallback to bash
      return process.env.SHELL || '/bin/zsh'
    } else {
      // Linux/Unix: use $SHELL, fallback to bash
      return process.env.SHELL || '/bin/bash'
    }
  }

  /**
   * Resolve a Windows shell to an absolute path. Never returns a bare name.
   * See {@link getDefaultShell} for the resolution order.
   *
   * Uses `this.fsExists` so tests can construct a `TerminalService` with a
   * fake `existsSync` and assert the resolution chain deterministically
   * without `vi.doMock('fs')` gymnastics.
   *
   * @internal exposed for testability
   */
  resolveWindowsShell(): string {
    // 1. Honor explicit $SHELL (WSL, Git Bash, user override) – only if it
    //    actually exists, otherwise fall through.
    const envShell = process.env.SHELL
    if (envShell && this.fsExists(envShell)) {
      return envShell
    }

    // 2. PowerShell 7+ (pwsh.exe)
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const pwshCandidates = [
      `${programFiles}\\PowerShell\\7\\pwsh.exe`,
      `${programFilesX86}\\PowerShell\\7\\pwsh.exe`
    ]
    for (const candidate of pwshCandidates) {
      if (this.fsExists(candidate)) return candidate
    }

    // 3. Windows PowerShell 5.1 (absolute path under %SystemRoot%)
    const systemRoot = process.env.SystemRoot || 'C:\\Windows'
    const winPowerShell = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    if (this.fsExists(winPowerShell)) {
      return winPowerShell
    }

    // 4. cmd.exe (absolute) – last-resort fallback. Validate %COMSPEC% and
    //    the hardcoded path so we never return a stale binding.
    const comspec = process.env.COMSPEC
    if (comspec && this.fsExists(comspec)) {
      return comspec
    }
    const cmdAbsolute = `${systemRoot}\\System32\\cmd.exe`
    if (this.fsExists(cmdAbsolute)) {
      return cmdAbsolute
    }

    // Truly nothing resolved – log and return the hardcoded path so the
    // PTY spawn produces a clear, observable error rather than us throwing
    // here from inside the resolver.
    logger.warn(
      '⚠️ resolveWindowsShell: no shell candidates exist; returning unvalidated cmd.exe path'
    )
    return cmdAbsolute
  }
}

// Export singleton instance
export const terminalService = new TerminalService()
