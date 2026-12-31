# Terminal Bootstrap Pattern

Non-interactive terminal initialization pattern that eliminates visible artifacts and provides a clean user experience across macOS, Linux, and Windows (Git Bash + PowerShell 7 / pwsh / Windows PowerShell 5.1 + cmd.exe).

## Overview

**Goal**: Zero visible commands during terminal startup

**Method**: Non-interactive shell script with marker handshake and strategy-based Windows shell dispatch

**Result**: Clean prompt with no visible `cd`, `pwd`, or `echo` commands — regardless of platform

## Bootstrap Pattern (No TTY Echo)

Shell is spawned with a non-interactive script that:

1. Changes to target directory
2. Prints working directory (for verification)
3. Echoes unique marker
4. On POSIX: `exec`s into interactive login shell
5. On Windows: bootstrap runs inside the interactive shell itself (no `exec` equivalent)

```bash
# POSIX (zsh/bash), cwd single-quote-escaped ('→'\'')
shell -c 'cd '\''/target/path'\''; pwd; echo __ERFANA_PWD_MARKER_...; exec -l "$SHELL" -i'

# Windows Git Bash (cwd single-quote-escaped POSIX style; `printf` wipes ConPTY buffer)
bash.exe -c 'cd '\''C:\Users\me\Dev\proj'\''; pwd; echo __ERFANA_PWD_MARKER_...; printf '\''\033[2J\033[3J\033[H'\''; exec -l '\''C:\Program Files\Git\usr\bin\bash.exe'\'' -i'

# Windows PowerShell (cwd single-quote-doubled '→''; `[Console]::Write` wipes ConPTY buffer)
pwsh.exe -NoLogo -NoProfile -NoExit -Command "Set-Location -LiteralPath 'C:\Users\me\Dev\proj' ; (Get-Location).Path ; Write-Output '__ERFANA_PWD_MARKER_...' ; [Console]::Write([char]27 + '[2J' + [char]27 + '[3J' + [char]27 + '[H') ; <dot-source the user's profiles>"

# Windows cmd.exe (cwd validated against metachar deny-list and passed as the spawn cwd; `pause` then `cls` wipes the ConPTY buffer, main writes `\r` after the marker)
cmd.exe /D /S /K "@echo off && cd && echo __ERFANA_PWD_MARKER_... && pause >nul && cls & echo on"   # started with cwd = C:\Users\me\Dev\proj
```

The trailing screen-clear step (`printf`, `[Console]::Write`, or `pause` + `cls` for cmd.exe) is Windows-specific and exists purely to wipe the ConPTY internal screen buffer before the interactive shell takes over – see [ConPTY resize-reflow mitigation](#4-conpty-resize-reflow-mitigation-windows) below.

## Why the specific shell flags

### POSIX

- `-c`: Execute command string (non-interactive, suppresses TTY echo)
- `exec -l "$SHELL" -i`: Replaces the bootstrap process with a login-mode (`-l`) interactive (`-i`) shell. User sees no process-tree artifact.

#### Fast-shell mode (E2E tests only)

When the main process sees `process.env.ERFANA_E2E_FAST_SHELL === '1'`, the POSIX bootstrap's final step changes from `exec -l "$SHELL" -i` to `exec /bin/sh -i`. `/bin/sh` reads no user rc files (no `.zshenv` / `.zshrc` / `.bash_profile` / `.bashrc`) and starts in well under 50 ms, eliminating any dependency on individual contributors' shell-init speed for terminal-driven E2E assertions. The env var is opt-in per E2E test via `electron.launch({ env: { ..., ERFANA_E2E_FAST_SHELL: '1' } })`; production startup and any run without the env var keeps the login-interactive `$SHELL` behaviour unchanged. See [docs/known-issues.md § E2E terminal-driven tests sensitive to user's shell init speed](../known-issues.md#e2e-terminal-driven-tests-sensitive-to-users-shell-init-speed).

### PowerShell

- `-NoProfile`: PowerShell does not load the profiles before the script; the script's last step dot-sources them itself (all users all hosts, all users this host, current user all hosts, current user this host – PowerShell's own order), each in its own `try`, so they still run after the cwd is set and after the screen clear, as before
- `-NoExit`: the same process stays as the interactive session once the script ends (`PowerShellBootstrapBuilder.build` returns `['-NoLogo', '-NoProfile', '-NoExit', '-Command', script]`). Until #305 round 8 the script ended with `& '<shell>' -NoLogo`, so the pid node-pty reported was a bootstrap PowerShell and the interactive shell was its child; on quit both ended with the console, and a program the user had started in its own console was left with a parent the quit cleanup had never been told about. Now the reported pid is the shell that runs the user's commands
- `-Command`: Execute the bootstrap script
- `Set-Location -LiteralPath`: `-LiteralPath` disables wildcard expansion and variable interpolation. Single-quoting the path further disables `$`-expansion. Every single-quote character in the cwd is doubled (`'` → `''`) – PowerShell treats the typographic quotes `‘ ’ ‚ ‛` (U+2018, U+2019, U+201A, U+201B) as the same quote, so they are doubled too (`escapePowerShellSingleQuotes` in `src/shared/powershellQuote.ts`, v0.22.0). Before that, a folder such as `Bob’s Files` ended the quoted path early.
- `Write-Output '<marker>'` with the marker also single-quoted: defensive — protects against marker format changes that might include shell-sensitive characters.

### cmd.exe

- `/D`: Disable AutoRun from registry (prevents `HKLM\...\AutoRun` commands from polluting the bootstrap)
- `/S`: With `/S`, cmd strips exactly the first and last quote of the `/K` argument and runs the rest verbatim, so the inner quotes survive.
- `/K`: Keep cmd.exe interactive after the command runs
- **Passed as one command-line string, not an argv array.** node-pty's `argsToCommandLine` wraps an array argument in quotes and rewrites each inner `"` as `\"` (the MSVCRT rule). cmd.exe does not understand that: a quoted `cd /d` fails, `&&` skips the marker, and the terminal stays blank because output is suppressed until the marker arrives. node-pty passes a `string` through as the ready-made command line. The cwd is **not** part of the string: `pty.spawn` starts the shell in the validated, normalized cwd, so there is no path quoting and no `%VAR%` / `!VAR!` expansion of the cwd. The deny-list (`"|^<>`) stays as defense in depth; `&` is allowed (see [cwd validation](#2-cwd-validation-windows-and-normalization)).
- **UNC cwds**: cmd.exe refuses a UNC current folder, prints its own warning (before the marker, so it is dropped) and starts in the Windows directory. `cd` then reports that directory and the handshake completes, so the terminal opens, but not in the UNC path.
- `& echo on` (unconditional, not `&&`): restores the prompt even if an earlier step failed, so a failure never leaves echo off with no prompt.
- `echo on` (last): `@echo off` would otherwise stay on and hide the prompt.
- `@echo off`: **Critical**. Without it, cmd.exe echoes the bootstrap commands back into the PTY, and `markerDetector` mis-parses the echoed `echo <marker>` line as the cwd, resulting in junk stored as `terminal.cwd`.
- `&&` chain: `@echo off`, `cd`, `echo <marker>`, `pause` and `cls` short-circuit; only `echo on` runs unconditionally.
- **`pause >nul` before `cls`**: ConPTY sends the final screen, not every line. A `cls` right after the marker lands in the same frame, so the cd line and the marker never reach the PTY stream and the missing-marker timeout fires after 10 s (found on a Windows run of #335). While cmd is idle in `pause`, ConPTY flushes the marker frame; main then writes `\r` (on marker detection, or on the timeout) and `cls` runs in its own frame, wiping ConPTY's buffer so a resize repaint cannot bring the cd line and marker back. Typed input is held until the `\r` has been sent (see § 4).
- **`PROMPT` is not overridden for cmd**: cmd reads `PROMPT`, so the app's `%n %~ $` would show literally. cmd keeps its default (or the user's own) prompt.
- `cd` with no args: cmd.exe's analog of `pwd`. Prints the working directory without needing a separate binary.

### Missing-marker safety net

`TerminalService` arms a 10 s timer at spawn. If the marker has not been seen by then (broken bootstrap, bad cwd, shell quirk), it logs a warning with lengths and counts only, marks the marker as received and the initialization as complete, and flushes the buffered output to the renderer, so the user sees the shell's error instead of a blank screen. The detector clears the timer when the marker does arrive. After a timeout it keeps watching a short tail of the output: a marker that arrives late runs the normal clear handshake and updates the cwd from the reported line. Every cleanup path (kill, exit, window close) clears the timer too.

## Initialization Phases

### 1. Environment Filtering (Security Layer)

**Purpose**: Prevent environment variable leakage

**Excluded Variables**:
- `NODE_ENV` — Development/build environment
- `ELECTRON_*` — Electron internal variables
- `npm_*` — npm package manager variables
- `INIT_CWD` — Initial working directory
- `VITE_*` — Vite build tool variables
- `FORCE_COLOR` — Color output control
- `COLORTERM` – removed, then set explicitly to `truecolor`
- `CLAUDECODE`, `CLAUDE_CODE_*` – Claude Code session markers. If Erfana itself was started from inside a Claude Code session, a `claude` launched in the terminal would otherwise believe it is a nested session and skip writing its transcript, which leaves the context status bar with nothing to read. `ANTHROPIC_*` variables are kept on purpose

**Preserved Variables**: `PATH`, `HOME`, `USER`, `SHELL`, `LANG`, and other standard environment variables.

**Implementation**: `TerminalService.cleanEnvironment()` filters the **merged** environment (`process.env` plus any caller-supplied `env`), so a caller cannot re-add a removed name. `TERM`, `COLORTERM`, `PS1`, `PROMPT` (not for cmd.exe) and `SHELL_SESSIONS_DISABLE` are then set on top. The renderer cannot supply an environment at all: `terminal:create` accepts `{ cwd?, cols, rows }` only.

### 2. cwd Validation (Windows) and Normalization

Before any Windows bootstrap is constructed, the cwd is validated and normalized.

**Validation** — `validateWindowsCwd(cwd)` in `WindowsTerminalBootstrap.ts`:
- Rejects any cwd containing characters from the deny-list: `" | ^ < > \r \n`
- Reason: `"` can break out of a double-quoted argument. `\r` / `\n` terminate PowerShell and bash single-quoted strings. `| ^ < >` are cmd.exe metacharacters only active *outside* quotes, but are retained as defense-in-depth in case a future bootstrap pathway passes the cwd outside a quoted argument.
- `&` is **not** rejected, because `C:\Work\R&D` is an ordinary folder name (#404). It is safe because no shell parses it: PowerShell and bash get the cwd only inside single quotes, and cmd.exe gets it only as the spawn working folder, never as command text. **A new builder must keep this rule.**
- `(` and `)` are **not** rejected — they are cmd command-grouping metacharacters only outside quotes and are literal inside `cd /d "…"`. Earlier versions rejected parens defensively; that locked out every path under `C:\Program Files (x86)\…` and was relaxed during Phase-2 UAT hardening.
- On rejection: `TerminalService.createTerminal` returns `{ error }` (was `null` before v0.19.0), logs an error, and emits an `'error'` event. **Hard contract**: callers must surface this to the user, not swallow it.
- **Long-path refusal (v0.19.0)**: before the deny-list runs, `isWindowsLongPath(cwd)` rejects a cwd over Win32 `MAX_PATH` with `TERMINAL_CWD_TOO_LONG_MESSAGE` ("This folder's path is longer than Windows allows for a terminal (260 characters). Move the project to a shorter path."), through the same `{ error }` + `'error'`-event path. Win32 `CreateProcess` hard-fails on such a cwd and node-pty reports only a bare `ENOENT`; the length is logged, never the path.

**Normalization** — `normalizeWindowsCwd(cwd)`:
- Strips trailing `\` or `/` separators (preserving drive roots like `C:\` → `C:\`)
- Keeps the spawn cwd and the path the shell reports back in agreement (the cmd bootstrap no longer embeds the cwd)

**POSIX parity**: the POSIX bootstrap rejects cwds containing `\r` or `\n` and uses canonical single-quote escaping (`'` → `'\''`) on the rest.

### 3. Marker Detection & Clear Handshake

**Service-Side Detection** (`TerminalService.ts`, `markerDetector` closure):

- Buffers all PTY output until the unique `__ERFANA_PWD_MARKER_<nonce>__` sentinel appears
- When detected, parses the **line immediately preceding** the marker as the cwd (from `cd`, `pwd`, or `Get-Location`)
- Emits `terminal:clear` on a bypass channel to the renderer
- Awaits renderer confirmation (`markClearComplete`, which sends `terminal:clearComplete`) before unblocking output forwarding

**Renderer-Side Clear** (`TerminalPanel/hooks/useXtermSession.ts`):

- Listens for `terminal:clear` on the bypass channel (`window.api.terminal.onClear`)
- Clears xterm screen and scrollback (`\x1b[2J\x1b[3J\x1b[H`, `CLEAR_SEQUENCE`)
- Confirms via `window.api.terminal.markClearComplete(terminalId)`

**Bypass channel**: `terminal:clear` events are separate from the data stream — the marker never appears in the rendered terminal.

### 4. ConPTY resize-reflow mitigation (Windows)

**Problem**: Windows ConPTY keeps an internal screen buffer and re-emits the full buffer contents back through the PTY stream on every terminal resize. The three-flag gating system (§ 5 below) blocks pre-marker data from reaching xterm.js on the *first pass*, but once the handshake completes, the gate opens — so a subsequent resize reflows the ConPTY buffer (which still contains the pwd + marker lines) back through the open gate and leaks them into xterm as a phantom header.

**Fix**: Each Windows bootstrap appends a screen-clear step **after** the marker but **before** handing off to the interactive shell:

| Shell | Clear mechanism | Scope |
|---|---|---|
| Git Bash | `printf '\033[2J\033[3J\033[H'` | Viewport + scrollback + cursor home |
| PowerShell / pwsh | `[Console]::Write([char]27 + '[2J' + [char]27 + '[3J' + [char]27 + '[H')` | Viewport + scrollback + cursor home |
| cmd.exe | `pause >nul && cls` (main writes `\r` after the marker) | Viewport + cursor home only, no scrollback clear – see [Known issues](../known-issues.md#cmdexe-terminals-can-leak-pre-bootstrap-text-into-scrollback-after-aggressive-resizing) |

cmd.exe needs the `pause`: ConPTY sends the final screen, not every line, so a `cls` right after `echo <marker>` lands in the same frame and the cd line and the marker never reach the PTY stream. While cmd sits idle in `pause`, ConPTY flushes the marker frame. On marker detection (or on the 10 s missing-marker timeout) `TerminalService` writes `\r`; `cls` then runs in a frame of its own and wipes ConPTY's buffer, so a later resize cannot repaint the cd line and marker. Without the clear (the previous `& echo on`-only design), every resize repainted the whole screen from `ESC[H` and sent the cd line and the marker again. Output after the marker is held until the renderer confirms its clear, so the `cls` frame and the prompt arrive after it; the renderer handshake stays (it also gates initialization). Input typed before the `\r` would be swallowed by `pause`, so `TerminalService.write` holds it and sends it, in order, when the clear handshake ends (renderer confirmation or the 3 s / 10 s fallback), not right behind the `\r` – a held Ctrl+C could otherwise cancel `cls & echo on`. The clear confirmation also sends the `\r` if the marker never arrived, so input is never held forever. The key is only written for a shell whose file name is `cmd` or `cmd.exe` (`isCmdExe`, on the trimmed, unquoted path), never for PowerShell, Git Bash or POSIX shells. The same test decides whether the builder emits `pause >nul && cls` at all: any other shell that falls to the catch-all builder (for example TCC) gets `/D /S /K "@echo off && cd && echo <marker> & echo on"`, with no pause and no `cls`.

The cwd read back from the output is accepted only if it looks like a Windows path (`C:\…` or `\\server\share`) on Windows, or an absolute path on POSIX. A Git Bash `/c/Users/…` line or a PowerShell `Microsoft.PowerShell.Core\FileSystem::\\srv\share` line is deliberately rejected, so `terminal.cwd` keeps the Windows spawn path that file links and the Claude status lookup expect.

The xterm.js-side handshake (§ 5) is unaffected — xterm still clears its own buffer via `\x1b[2J\x1b[3J\x1b[H` when the renderer receives `terminal:clear`.

### 5. Three-Flag Gating System

**Purpose**: Ensure zero artifacts leak through to the renderer

**Flags** (per terminal instance):

| Flag | Meaning |
|---|---|
| `hasReceivedMarker` | Bootstrap completed — marker detected |
| `initializationComplete` | Renderer confirmed clear |
| `isClearing` | Clear operation in flight |

**Gating logic**: output forwarding is blocked until the marker is received AND the clear is confirmed AND no clear is in progress. This prevents:
- Pre-marker bootstrap data (echoed `cd`, etc. on shells where echo can't be fully suppressed)
- Renderer-before-clear output (would appear above the fresh prompt)
- Mid-clear interleaving

### 6. Interactive Shell Begins

**User experience**: clean prompt, no initialization artifacts, all commands and output display normally.

**Shell behavior**:
- POSIX login shell sources RC files (`.zshrc`, `.bash_profile`) — Homebrew paths, aliases, functions available
- PowerShell loads the user's profiles after the cwd is set (the script dot-sources them; `-NoProfile` only stops PowerShell loading them before the script)
- cmd.exe runs without AutoRun (`/D`) for the same reason

## Windows shell selection and fallback chain

`TerminalService.resolveWindowsShell()` selects a Windows shell binary via an ordered fallback chain. Each step is `fs.existsSync`-validated; the resolver never returns a bare command name.

1. `$SHELL` (if set and file exists) — honors user preference. Git Bash users typically have `$SHELL=C:\Program Files\Git\usr\bin\bash.exe` set in their environment, in which case Git Bash is picked here.
2. `%ProgramFiles%\PowerShell\7\pwsh.exe` — PowerShell 7+ native install
3. `%ProgramFiles(x86)%\PowerShell\7\pwsh.exe` — PowerShell 7+ x86 install
4. `<%SystemRoot%>\System32\WindowsPowerShell\v1.0\powershell.exe` — Windows PowerShell 5.1
5. `%COMSPEC%` (validated)
6. `<systemRoot>\System32\cmd.exe` (validated)
7. **Fallback**: logs `logger.warn` and returns hardcoded `<systemRoot>\System32\cmd.exe` (unvalidated last resort)

**Intentionally deferred**: Microsoft Store pwsh under `%LOCALAPPDATA%\Microsoft\WindowsApps`, Git Bash *auto-discovery when `$SHELL` is unset* (users who have Git Bash installed but no `$SHELL` env var currently get PowerShell/cmd), WSL (`wsl.exe`).

## Strategy pattern: `WindowsBootstrapBuilder`

Windows shell bootstrap is implemented via a strategy pattern in `src/main/services/WindowsTerminalBootstrap.ts` so that future shells (WSL) can be added by *writing a new class*, not by modifying a switch.

**Interface**:
```typescript
export type WindowsBootstrapKind = 'powershell' | 'git-bash' | 'cmd.exe'

export interface WindowsBootstrapBuilder {
  readonly kind: WindowsBootstrapKind
  readonly shellKind: ShellKind // 'posix' | 'cmd' | 'powershell' – quoting flavour (#164)
  canHandle(shell: string): boolean
  build(args: { shell: string; cwd: string; marker: string }): string[] | string
}
```

- `kind` is a stable identifier (`'powershell'`, `'git-bash'`, `'cmd.exe'`, typed as the `WindowsBootstrapKind` union so a `switch` on it is exhaustively checked) used in logging (see `🔵 Windows shell kind: …` log line) and for diagnostics.
- `shellKind` is the quoting flavour the spawned shell speaks (`ShellKind` from `src/shared/shellKind.ts`); it is recorded on the `TerminalInstance` and returned to the renderer in the `terminal:create` response so pasted paths can be quoted per terminal (#164).
- `build()` returns the raw `shellArgs` passed to node-pty: an argv array for PowerShell and Git Bash, one ready-made command-line string for cmd.exe (see [cmd.exe](#cmdexe)). `kind` and `shellKind` are surfaced separately via `buildWindowsBootstrap()`'s return value: `{ kind, shellKind, shellArgs }`.

**Default builders** (`DEFAULT_WINDOWS_BOOTSTRAP_BUILDERS`, **precedence order matters**):
1. `PowerShellBootstrapBuilder` — matches `pwsh`, `pwsh-preview`, `powershell` (regex covers forward-slash Git Bash paths)
2. `GitBashBootstrapBuilder` — matches `bash` and `bash.exe` after a path separator; emits POSIX-style bootstrap with absolute shell path (so `$SHELL` doesn't need to be set inside the spawned bash)
3. `CmdExeBootstrapBuilder` — catch-all fallback

**Dispatch**: `buildWindowsBootstrap({ shell, cwd, marker })` iterates builders, returns `{ kind, shellKind, shellArgs }` for the first `canHandle(shell) === true`.

**Shell-kind detection regexes**:
- PowerShell: `/(?:^|[/\\])(pwsh(?:-preview)?|powershell)(?:\.exe)?$/i` — handles forward slashes, `pwsh-preview.exe`, and missing `.exe` extension.
- Git Bash: `/(?:^|[/\\])bash(?:\.exe)?$/i` — same path-separator flexibility; explicitly does **not** match `bashful` or other substring-only names.

## Constructor dependency injection seam

`TerminalService` accepts an optional `fsExists` function to make `resolveWindowsShell()` testable without module mocking:

```typescript
constructor(
  private readonly fsExists: (p: string) => boolean = existsSync
) { super() }
```

Tests construct a fresh instance with a fake: `new TerminalService((p) => existing.has(p))`. This replaced `vi.doMock('fs')` gymnastics that previously could pass for the wrong reason (ESM static-binding concerns).

The exported singleton uses the default and behaves identically to production.

## Platform differences summary

### POSIX (macOS/Linux)

```bash
/bin/zsh -c 'cd '\''/path'\''; pwd; echo MARKER; exec -l /bin/zsh -i'
```

- Single-quote escape canonical form `'\''` (close, escape, reopen)
- `exec -l "$SHELL" -i`: login + interactive replacement
- cwd rejected if it contains `\r` or `\n` (rare, but would break quoting)

### Windows Git Bash (`bash.exe` from Git for Windows)

```bash
bash.exe -c 'cd '\''C:\path'\''; pwd; echo MARKER; printf '\''\033[2J\033[3J\033[H'\''; exec -l '\''C:\Program Files\Git\usr\bin\bash.exe'\'' -i'
```

- `-c`: execute command string (non-interactive – no TTY echo of bootstrap commands)
- Single-quoted cwd uses POSIX `'\''` escape form; backslashes are literal inside POSIX single quotes, so Windows paths pass through unchanged (MSYS accepts both `C:\…` and `/c/…`)
- `printf '\033[2J\033[3J\033[H'` wipes ConPTY's screen buffer + scrollback before the interactive shell takes over (see § 4)
- `exec -l '<absolute-shell-path>' -i`: login + interactive replacement. The absolute path is used instead of `$SHELL` because bash spawned via `bash -c '…'` has no guaranteed `$SHELL` value
- cwd rejected if it contains `\r` / `\n` (POSIX single-quote breakage)

### Windows PowerShell (5.1 and 7+)

```
pwsh.exe -NoLogo -NoProfile -NoExit -Command "Set-Location -LiteralPath 'C:\path' ; (Get-Location).Path ; Write-Output 'MARKER' ; [Console]::Write([char]27 + '[2J' + [char]27 + '[3J' + [char]27 + '[H') ; foreach ($erfanaProfile in @($PROFILE.AllUsersAllHosts, …, $PROFILE.CurrentUserCurrentHost)) { … try { . $erfanaProfile } catch { Write-Error $_ } }"
```

- `-NoProfile`: PowerShell skips its own profile loading; the script dot-sources the profiles at its end instead, so they run after the cwd is set
- `-NoExit`: this process stays as the interactive session (one process, so the pid node-pty reports is the user's shell – #305)
- `-Command`: run the script string
- `Set-Location -LiteralPath`: disable glob/variable expansion; every single-quote character in the cwd doubled, plain and typographic (`'` → `''`, `’` → `’’`)
- `[Console]::Write([char]27 + '[2J' + ...)`: wipes ConPTY's screen buffer + scrollback before the interactive session takes over (see § 4)
- the profile loader: dot-sources each existing profile in PowerShell's order; a failing one prints its error and the next still runs
- cwd rejected if it contains `\r` / `\n`

### Windows cmd.exe

```cmd
cmd.exe /D /S /K "@echo off && cd && echo MARKER && pause >nul && cls & echo on"
```

- `/D`: disable AutoRun
- `/S`: strip exactly the outer quote pair of the `/K` argument
- `/K`: keep cmd.exe interactive after the bootstrap completes
- `@echo off`: critical — without it, cmd.exe echoes bootstrap commands back into PTY, and `markerDetector` mis-parses the echoed `echo MARKER` line as the cwd
- `pause >nul && cls`: see the cmd.exe section above; the [cmd.exe caveat](../known-issues.md#cmdexe-terminals-can-leak-pre-bootstrap-text-into-scrollback-after-aggressive-resizing) covers the ConPTY buffer
- cwd rejected if it contains any of `"|^<>\r\n` (parens are allowed — unblocks `C:\Program Files (x86)\…` – and so is `&`)

### Shell kind classification regex (code)

```typescript
/(?:^|[/\\])(pwsh(?:-preview)?|powershell)(?:\.exe)?$/i
```

Handles: `C:\tools\pwsh\pwsh.exe`, `/c/Program Files/PowerShell/7/pwsh.exe` (Git Bash path format), `pwsh-preview.exe`, bare `powershell`, `POWERSHELL.EXE` (case-insensitive).

## Testing

**Test coverage**:
- `src/main/services/TerminalService.test.ts` — service integration tests (spawn dispatch, bootstrap script shape per platform, cwd validation, POSIX escape, `resolveWindowsShell` fallback chain).
- `src/main/services/WindowsTerminalBootstrap.test.ts` — isolated unit tests for the builder strategy: each builder's `canHandle` regex, dispatch-chain precedence, emitted-script shape (including the Windows-specific ConPTY clear step), single-quote escape rules, deny-list accept/reject cases (including the `C:\Program Files (x86)\…` regression), and `normalizeWindowsCwd` trailing-separator rules.

**Key test scenarios**:
- ECHO-ON realism: simulate cmd.exe emitting the echoed script line + cwd + marker, assert `terminal.cwd` parses as the actual cwd (catches the Phase-1 blocker regression)
- cwd validation deny-list: `it.each` over `["|^<>\r\n]` rejected; apostrophe, `$`, space, `(`, `)`, `&` allowed
- `C:\Program Files (x86)\…` accepted (Phase-2 UAT regression guard)
- Shell-kind classification: 10+ cases covering forward/back slashes, `pwsh-preview`, `.exe` optional, Git Bash paths
- `resolveWindowsShell` fallback chain: each step independently verified via DI'd `fsExists`
- Trailing-backslash normalization: `C:\Users\me\Dev\` → `C:\Users\me\Dev`; drive root `C:\` preserved
- POSIX single-quote escape: `/path/with'quote` → `/path/with'\''quote`
- `$SHELL` DNE fallback: env var set but file missing → next step
- Dispatch precedence: custom builder placed before defaults wins over the defaults

**Mocking-validity smoke check**: flipping the constructor default to `() => false` (everything missing) causes all `resolveWindowsShell` tests to fail — proves the DI seam is actually being exercised.

## Implementation Files

- `src/main/services/TerminalService.ts` – service, bootstrap dispatch, marker detection, three-flag gating, `resolveWindowsShell` fallback chain
- `src/main/services/WindowsTerminalBootstrap.ts` — strategy interface + `PowerShellBootstrapBuilder` / `GitBashBootstrapBuilder` / `CmdExeBootstrapBuilder` + `validateWindowsCwd` / `normalizeWindowsCwd` helpers
- `src/main/services/WindowsTerminalBootstrap.test.ts` — unit tests for the strategy layer (added during Phase-2 UAT hardening); `WindowsTerminalBootstrap.profiles.test.ts` covers the PowerShell profile loader
- `src/shared/powershellQuote.ts` – PowerShell single-quote escaping shared by the bootstrap and the renderer's path quoting
- `src/renderer/src/components/Panels/TerminalPanel/hooks/useXtermSession.ts` — clear handler + `markClearComplete` confirmation (sent once `TerminalPanel.tsx` reports its data listener attached)
- `src/main/ipc/terminal-handlers.ts` — clear event bypass channel
- `src/preload/terminalBridge.ts` — `onClear()` and `markClearComplete()` API

## Related documentation

- [Terminal README](./README.md) — overall terminal features
- [Scroll Fixes](./scroll-fixes.md) — scroll preservation
- [Flickering Prevention](./flickering-prevention.md) — rendering stability
- [Troubleshooting](./troubleshooting.md) — known issues
- [Windows implementation plan](../windows/implementation-plan.md) — full Windows parity roadmap; Phase 1 is where this bootstrap design landed
- [node-pty documentation](https://github.com/microsoft/node-pty) — underlying PTY library
