// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The target terminal's words (spec 025, 025-FR-061; design deck *Target
 * chooser* and *Guard, pre-warn and failure messages*). Pure, and shared by
 * every Select-mode surface that sends a prompt to a terminal: the browser
 * tab's dialog and the Markdown and HTML previews' prompt send.
 */
import type { TargetStatusResponse } from '../../../../shared/ipc/browser-tab-schema'

/** The name the one terminal panel goes by in the target's words. */
export const TERMINAL_NAME = 'Terminal'

/** The target terminal as the toolbar and the dialog name it. */
export interface TargetView {
  /** `→ {name} · {process}`, or "No terminal open". */
  readonly text: string
  /** The accessible name: the visible words first (AX-13), then the state. */
  readonly name: string
  /** A shell or no terminal: the warning icon shows. */
  readonly warn: boolean
}

/** The foreground status of a terminal, or `null` while it is not read yet. */
export type TargetStatus = Pick<TargetStatusResponse, 'kind' | 'process'> | null

/**
 * The target's words (deck *Target chooser*).
 *
 * @param terminal - The terminal's name, or `null` when none is open
 * @param status - Its foreground, or `null` while unknown
 * @returns {@link TargetView}
 */
export function targetView(terminal: string | null, status: TargetStatus): TargetView {
  if (terminal === null) return { text: 'No terminal open', name: 'No terminal open, target terminal', warn: true }
  const process = status?.process ?? null
  if (status === null || status.kind === 'unknown' || process === null) {
    return { text: `→ ${terminal} · …`, name: `${terminal}, target terminal, process not known yet`, warn: false }
  }
  if (status.kind === 'shell') {
    return { text: `→ ${terminal} · ${process}`, name: `${terminal} · ${process}, target terminal, no agent running`, warn: true }
  }
  return { text: `→ ${terminal} · ${process}`, name: `${terminal} · ${process}, target terminal`, warn: false }
}

/**
 * A message in the dialog's banner slot (025-FR-061, S-23). The prompt goes
 * to the most recently focused terminal – there is no chooser (#509) – so a
 * shell in front is answered by showing the terminal, where the user starts
 * the agent or focuses another terminal.
 */
export type TargetBanner =
  | { readonly kind: 'preWarnShell' | 'guardShell'; readonly text: string; readonly action: 'showTerminal' }
  | { readonly kind: 'preWarnNoTerminal' | 'guardNoTerminal'; readonly text: string; readonly action: 'openTerminal' }
  | { readonly kind: 'sendAnyway'; readonly text: string; readonly action: 'sendAnyway' }

/** A banner's one button. */
export type TargetBannerAction = TargetBanner['action']

/** Whether `banner` answers a refused send (it takes focus, M-14) rather than warning ahead of one. */
export function isGuardBanner(banner: TargetBanner): boolean {
  return banner.kind.startsWith('guard') || banner.kind === 'sendAnyway'
}

/**
 * The warning shown as the dialog opens on a target that is not an agent (M-28).
 *
 * @param terminal - The target's name, or `null` with no terminal
 * @param status - Its foreground
 * @returns The pre-warning, or `null` for an agent or a status not read yet
 */
export function preWarning(terminal: string | null, status: TargetStatus): TargetBanner | null {
  if (terminal === null) {
    return { kind: 'preWarnNoTerminal', text: 'No terminal open. Open one and start your agent there before you send.', action: 'openTerminal' }
  }
  if (status?.kind !== 'shell') return null
  return {
    kind: 'preWarnShell',
    text: `${terminal} is running ${status.process ?? 'a shell'}, not an agent. Start your agent there before you send.`,
    action: 'showTerminal'
  }
}

/**
 * The banner of a send the shell guard refused (025-FR-061, S-23).
 *
 * @param kind - What main's guard found
 * @param terminal - The target's name
 * @param process - The foreground main read, when it has one
 * @returns The banner, with the button that answers it
 */
export function guardBanner(kind: 'shell' | 'wrapper' | 'unknown' | 'noTerminal', terminal: string | null, process: string | null): TargetBanner {
  if (kind === 'noTerminal' || terminal === null) {
    return {
      kind: 'guardNoTerminal',
      text: 'No agent is running in a terminal – no terminal is open. Open one, start your agent there, then send again.',
      action: 'openTerminal'
    }
  }
  if (kind === 'shell') {
    return { kind: 'guardShell', text: `No agent is running in ${terminal} – start your agent there, then send again.`, action: 'showTerminal' }
  }
  const what = kind === 'wrapper' && process !== null ? `${terminal} is running ${process}` : `Erfana can't tell what ${terminal} is running`
  return { kind: 'sendAnyway', text: `${what} – it may not be your agent. Send anyway?`, action: 'sendAnyway' }
}
