// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The words of sending a prompt to a terminal (spec 025, 025-FR-061; #530
 * design § Sending prompts, toasts T1 and T2, QG L3). Pure, and in the
 * services layer (QG F10) so the send path and every tab share them; moved
 * from `components/terminalTarget/targetWords.ts`.
 *
 * - The target, as the browser toolbar names it ({@link targetView}).
 * - The pre-warning a dialog opens with on a bare shell or no terminal
 *   ({@link preWarning}): the context box's target line ({@link sendsTo}
 *   otherwise).
 * - A refused send – a bare shell (T1) or no terminal (T2) – and a prompt that
 *   was pasted but whose Enter did not go ({@link sendProblem}). There is no
 *   "Send anyway?" any more: anything but a bare shell gets the prompt (N2).
 */
import type { TargetStatusResponse } from '../../../../shared/ipc/browser-tab-schema'
import type { SendPromptOutcome } from '../../../../shared/ipc/terminal-schema'

/** The name the one terminal panel goes by in the target's words. */
export const TERMINAL_NAME = 'Terminal'

/** The title of a send that did not go (T1, T2, a failed write). */
export const SEND_ERROR_TITLE = 'Prompt not sent'

/** The title of a prompt that is in the terminal but was not submitted (QG L3; owner review at UAT, U2). */
export const PASTED_TITLE = 'Prompt pasted, not sent'

/** The message of a send that failed for a reason other than the guard. */
export const SEND_FAILED_TEXT = "Erfana couldn't type the prompt into the terminal. Try again."

/** The words under a dialog's field when its send itself threw (a bug, not a refusal). */
export const SEND_THREW_TEXT = `${SEND_ERROR_TITLE}. ${SEND_FAILED_TEXT}`

/** T1: a bare shell in front of `terminal`. */
export function shellText(terminal: string): string {
  return `${terminal} shows a shell with nothing running. Start your agent there, then send again.`
}

/** T2: no terminal to send to. */
export const NO_TERMINAL_TEXT = 'No terminal is open. Open one, start your agent, then send again.'

/** QG L3: the prompt reached `terminal`, Enter did not. */
export function pastedText(terminal: string): string {
  return `${terminal} has the prompt, but Enter did not reach it. Press Enter in the terminal to send it.`
}

/**
 * A prompt dialog's target line: where Send goes (#530 slice 6, context box).
 *
 * @param process - The terminal's foreground program, or `null` while it is not known
 * @param terminal - The terminal's name
 * @returns e.g. "Sends to Terminal · claude"
 */
export function sendsTo(process: string | null, terminal: string = TERMINAL_NAME): string {
  return `Sends to ${terminal} · ${process ?? '…'}`
}

/**
 * A prompt dialog's target line when a wrapper (`tmux`, `ssh`, `docker`, …)
 * is in front (#530 QG-7 S1): Send still goes (SEC-2, owner-accepted), but
 * Erfana cannot see what runs inside it, so the line says so.
 *
 * @param process - The wrapper's name
 * @param terminal - The terminal's name
 */
export function sendsToWrapper(process: string, terminal: string = TERMINAL_NAME): string {
  return `${sendsTo(process, terminal)} – Erfana can't see what runs inside it. Check your agent is in front before you send.`
}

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
 * The warning a prompt dialog opens with on a target that is not an agent
 * (M-28): the context box's target line (#530 slice 6), never a toast. The
 * prompt goes to the most recently focused terminal – there is no chooser
 * (#509) – so the action says where to start the agent.
 */
export type TargetBanner =
  | { readonly kind: 'preWarnShell'; readonly text: string; readonly action: 'showTerminal' }
  | { readonly kind: 'preWarnNoTerminal'; readonly text: string; readonly action: 'openTerminal' }

/**
 * The warning shown as the dialog opens on a target that is not an agent (M-28).
 *
 * @param terminal - The target's name, or `null` with no terminal
 * @param status - Its foreground
 * @returns The pre-warning, or `null` for anything but a bare shell or no terminal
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

/** What to tell the user about a send that did not simply go. */
export interface SendProblem {
  readonly type: 'error' | 'warning'
  readonly title: string
  readonly message: string
  /** T2's button: open a terminal. */
  readonly action?: 'openTerminal'
}

/**
 * The toast for a send's outcome, or `null` for one that was sent.
 *
 * @param outcome - How main's `terminal:sendPrompt` (or the guard before it) ended
 * @param terminal - The target's name
 * @param failedText - The message of a `failed` send, when the caller knows why
 */
export function sendProblem(outcome: SendPromptOutcome, terminal: string = TERMINAL_NAME, failedText: string = SEND_FAILED_TEXT): SendProblem | null {
  switch (outcome) {
    case 'sent':
      return null
    case 'refusedShell':
      return { type: 'error', title: SEND_ERROR_TITLE, message: shellText(terminal) }
    case 'noTerminal':
      return { type: 'error', title: SEND_ERROR_TITLE, message: NO_TERMINAL_TEXT, action: 'openTerminal' }
    case 'pastedEnterFailed':
      // Never "not sent" once the text reached the terminal (QG L3).
      return { type: 'warning', title: PASTED_TITLE, message: pastedText(terminal) }
    case 'failed':
      return { type: 'error', title: SEND_ERROR_TITLE, message: failedText }
  }
}

/**
 * A refused send's words as one line under a dialog's field (#530
 * #dialog-send-error): "Prompt not sent. Terminal shows a shell with nothing
 * running. Start your agent there, then send again."
 */
export function inlineSendError(problem: Pick<SendProblem, 'title' | 'message'>): string {
  return `${problem.title}. ${problem.message}`
}
