// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one rule that decides whether a prompt may be typed into a terminal
 * (#530 slice 4, QG A8; spec 025 025-FR-061; owner decision 2026-12-14).
 *
 * - A terminal that shows a bare shell (the executable's basename, lower
 *   case, `.exe` and a login `-` removed, in {@link SHELL_NAMES}) is refused:
 *   a prompt typed there would run as shell commands.
 * - No terminal – an unknown id, or one another window owns – is refused.
 * - Everything else gets the prompt: an agent, any other program, a wrapper
 *   ({@link WRAPPER_NAMES}) and a foreground that cannot be read.
 *   The wrapper and unknown cases are an owner-accepted risk (SEC-2): the
 *   program behind a wrapper cannot be seen, and asking "Send anyway?" was
 *   removed (N2).
 *
 * The rule lives here only. The browser's `writeCapture` and the main-side
 * prompt write (`promptSend.ts`) both call {@link guardOf}; the renderer reads
 * the status for display and never decides.
 */
import type { ForegroundRead } from '../terminalForegroundRead'

/**
 * The shells of 025-FR-061, plus the less common ones a user may run bare
 * (#530 QG-7 S3). `busybox` is here because `busybox sh` names the
 * foreground `busybox`; its `ash` and `sh` links name themselves.
 */
export const SHELL_NAMES: ReadonlySet<string> = new Set([
  'bash', 'zsh', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'pwsh', 'powershell', 'cmd', 'wsl',
  'ash', 'mksh', 'yash', 'oksh', 'loksh', 'xonsh', 'elvish', 'busybox'
])

/**
 * Programs that stand between the terminal and what runs inside them (S-23),
 * by the name the foreground shows while they run (#530 QG-7 S1). Display
 * only – a wrapper still gets the prompt (SEC-2); the dialog's target line
 * warns that Erfana cannot see inside it.
 *
 * - Remote and privilege: `ssh`, `mosh-client` (what `mosh` execs; `mosh`
 *   itself while it connects), `sudo`, `su`, `doas`.
 * - Multiplexers and recorders: `tmux`, `screen`, `zellij`, `script`;
 *   `byobu` usually execs tmux or screen, which then names it.
 * - Containers and VMs: `docker` and `podman` (`exec`, `run -it`), `kubectl`
 *   (`exec`), `distrobox` / `distrobox-enter` (until they exec podman or
 *   docker), `vagrant` (`vagrant ssh` before it execs ssh).
 * - Environments: `poetry` (`poetry shell`, `poetry run`).
 */
export const WRAPPER_NAMES: ReadonlySet<string> = new Set([
  'ssh', 'mosh', 'mosh-client', 'sudo', 'su', 'doas',
  'tmux', 'screen', 'zellij', 'script', 'byobu',
  'docker', 'podman', 'kubectl', 'distrobox', 'distrobox-enter', 'vagrant',
  'poetry'
])

/** The class of a terminal's foreground, as the status shows it. */
export type TargetKind = 'agent' | 'shell' | 'wrapper' | 'unknown'

/** A terminal's status, or no terminal. `fresh: false` marks a display read from an old (or no) process snapshot. */
export type TargetVerdict =
  | { readonly kind: 'noTerminal' }
  | { readonly kind: TargetKind; readonly process: string | null; readonly fresh?: boolean }

/** Why the guard refused a prompt: a bare shell in front, or no terminal. */
export interface GuardRefusal {
  readonly kind: 'shell' | 'noTerminal'
  readonly process: string | null
}

/** The executable name as 025-FR-061 compares it. */
export function normaliseExecutable(name: string): string {
  const base = name.trim().split(/[\\/]/).pop() ?? ''
  return base.replace(/^-+/, '').toLowerCase().replace(/\.exe$/, '')
}

/** The class of a foreground executable name (025-FR-061, S-23). */
export function classifyForeground(name: string): TargetKind {
  const exe = normaliseExecutable(name)
  if (exe === '') return 'unknown'
  if (SHELL_NAMES.has(exe)) return 'shell'
  if (WRAPPER_NAMES.has(exe)) return 'wrapper'
  return 'agent'
}

/**
 * The verdict for a foreground read: `null` (no such terminal) is no terminal;
 * the terminal's own shell is `shell`; a program is classed by its name.
 */
export function verdictOfRead(read: ForegroundRead | null): TargetVerdict {
  if (read === null) return { kind: 'noTerminal' }
  if (read.kind === 'unknown') return { kind: 'unknown', process: null, fresh: read.fresh }
  const process = normaliseExecutable(read.name)
  if (process === '') return { kind: 'unknown', process: null }
  return { kind: read.kind === 'shell' ? 'shell' : classifyForeground(process), process }
}

/**
 * The guard: the refusal for a verdict, or null when the prompt may be typed.
 * Only a bare shell and no terminal refuse; a wrapper and an unknown
 * foreground pass (owner decision 2026-12-14, SEC-2 accepted).
 */
export function guardOf(verdict: TargetVerdict): GuardRefusal | null {
  if (verdict.kind === 'noTerminal') return { kind: 'noTerminal', process: null }
  if (verdict.kind === 'shell') return { kind: 'shell', process: verdict.process }
  return null
}
