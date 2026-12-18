// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Sending a text prompt to the terminal (#530 slice 4; QG A8, A13, L3;
 * replaces `ContextMenu/previewPromptSend.ts`). The Markdown and HTML
 * previews' prompt items send through {@link sendTextPrompt}; the browser's
 * held capture is the second transport (`BrowserPanel/browserSend.ts`), with
 * the same outcomes and words ({@link outcomeOf}, `sendWords.ts`).
 *
 * - The target is the terminal store's `activeTerminalId` – the most
 *   recently focused terminal. With none: T2 ("No terminal is open…", with
 *   Open terminal), nothing written, no panel opened or waited for.
 * - The renderer decides nothing about the target. The rendered prompt goes
 *   to main's `terminal:sendPrompt`, which reads the foreground right before
 *   the paste and again before Enter, refuses only a bare shell (T1) or no
 *   terminal (T2), and presses Enter for every prompt (UAT 9).
 * - Text that reached the terminal is never reported "not sent": a held-back
 *   Enter is "Prompt pasted, not sent" (QG L3).
 * - After a send the terminal panel shows without taking focus, and the tab's
 *   polite region says "Sent {action} to {terminal}".
 */
import { getPrompt } from '../../prompts/registry'
import type { PromptVariables } from '../../prompts/types'
import { executePromptTemplate, type PromptResult } from '../../utils/panelUtils'
import { useTerminalStore } from '../../stores/useTerminalStore'
import { sentAnnouncement } from '../../../../shared/selectMode/selectModeCopy'
import { ERROR_MESSAGES, ErrorCode } from '../../../../shared/errors'
import type { SendPromptOutcome } from '../../../../shared/ipc/terminal-schema'
import { inlineSendError, sendProblem, TERMINAL_NAME, type SendProblem } from './sendWords'
import { showSendProblem } from './sendToast'
import { logger } from '../../utils/logger'
import type { PromptSendAnswer } from './promptSendAnswer'

/** How a send ended, with the foreground main read. */
export interface GuardedSendResult {
  readonly outcome: SendPromptOutcome
  readonly process: string | null
}

/** One text prompt. */
export interface TextPromptRequest {
  readonly promptId: string
  readonly variables: PromptVariables
  /** Says a sentence in the tab's polite region. */
  readonly announce: (text: string) => void
}

/** What the send needs from the app; the defaults are the real stores and services. */
export interface TextPromptDeps {
  readonly activeTerminalId: () => string | null
  readonly execute: typeof executePromptTemplate
  readonly showProblem: (problem: SendProblem | null) => void
}

/** The real stores and services. */
export const DEFAULT_TEXT_PROMPT_DEPS: TextPromptDeps = {
  activeTerminalId: () => useTerminalStore.getState().activeTerminalId,
  execute: executePromptTemplate,
  showProblem: showSendProblem
}

/** The outcome of an `executePromptTemplate` send: main's answer, else `failed` (it never reached main). */
export function outcomeOf(result: PromptResult): SendPromptOutcome {
  return result.outcome ?? (result.success ? 'sent' : 'failed')
}

/**
 * The words for a send that failed before or at main: a refusal before the
 * send says why in its own message (validation, or a file name Erfana cannot
 * put in a prompt – SEC-2, `UnsafeFileRefError`); any other failure in its
 * error code's words, a send failure when there is no error.
 */
export function failedTextOf(result: PromptResult): string {
  if (result.error?.code === ErrorCode.PROMPT_VALIDATION_FAILED && result.error.message !== '') return result.error.message
  return ERROR_MESSAGES[result.error?.code ?? ErrorCode.PROMPT_SEND_FAILED]
}

/**
 * Send one text prompt to the most recently focused terminal.
 *
 * @param request - The prompt, its variables, and the tab's announce.
 * @param deps - The stores and services; the real ones by default.
 * @returns How the send ended. Every outcome but `sent` has shown its toast.
 */
export async function sendTextPrompt(request: TextPromptRequest, deps: TextPromptDeps = DEFAULT_TEXT_PROMPT_DEPS): Promise<GuardedSendResult> {
  const config = getPrompt(request.promptId)
  if (config === null) {
    deps.showProblem(sendProblem('failed', TERMINAL_NAME, ERROR_MESSAGES[ErrorCode.PROMPT_NOT_FOUND]))
    return { outcome: 'failed', process: null }
  }
  const terminalId = deps.activeTerminalId()
  if (terminalId === null) {
    deps.showProblem(sendProblem('noTerminal', TERMINAL_NAME))
    return { outcome: 'noTerminal', process: null }
  }
  let result: PromptResult
  try {
    result = await deps.execute(request.promptId, request.variables, {
      terminalId,
      openPanel: false,
      reveal: 'withoutFocus',
      showToast: false
    })
  } catch (error) {
    logger.error('Failed to execute prompt', error instanceof Error ? error : undefined)
    result = { success: false }
  }
  const outcome = outcomeOf(result)
  deps.showProblem(sendProblem(outcome, TERMINAL_NAME, outcome === 'failed' ? failedTextOf(result) : undefined))
  if (outcome === 'sent') request.announce(sentAnnouncement(config.label, TERMINAL_NAME))
  return { outcome, process: result.process ?? null }
}

/**
 * What an open prompt dialog does with its send (#530 slice 6, T1/T2 dialog
 * exception, QG L3): `null` – it closes (sent, or pasted with Enter held
 * back, whose warning toast has shown); `{ error }` – it stays open with the
 * words kept and the error under the field, read out as an alert;
 * `{ keepDraft: true }` – the host closed it with nothing sent, the text kept.
 */
export type DialogSendAnswer = PromptSendAnswer

/**
 * Send one text prompt from an open dialog: a refusal (`refusedShell`,
 * `noTerminal`, `failed`) is the dialog's inline error, never a toast – a
 * toast could not be reached from the keyboard while the dialog holds focus.
 * "Prompt pasted, not sent" still toasts: the dialog closes, since a second
 * Send would paste twice.
 *
 * @param request - The prompt, its variables, and the tab's announce
 * @param deps - The stores and services; the real ones by default
 * @returns How the send ended, and the dialog's {@link DialogSendAnswer}
 */
export async function sendTextPromptFromDialog(
  request: TextPromptRequest,
  deps: TextPromptDeps = DEFAULT_TEXT_PROMPT_DEPS
): Promise<{ readonly outcome: SendPromptOutcome; readonly answer: DialogSendAnswer }> {
  // A holder, not a `let`: the assignment happens inside the callback.
  const refused: { problem: SendProblem | null } = { problem: null }
  const { outcome } = await sendTextPrompt(request, {
    ...deps,
    showProblem: problem => {
      if (problem?.type === 'error') refused.problem = problem
      else deps.showProblem(problem)
    }
  })
  return { outcome, answer: refused.problem === null ? null : { error: inlineSendError(refused.problem) } }
}

/**
 * The dialog's answer for a send made by another transport (the editor's,
 * the browser capture's), with the same rule as {@link sendTextPromptFromDialog}.
 *
 * @param outcome - How the send ended
 * @param failedText - The message of a `failed` send, when the caller knows why
 * @param show - Shows the "pasted, not sent" warning; the toast by default
 * @param terminal - The target's name
 * @returns {@link DialogSendAnswer}
 */
export function dialogAnswerOf(
  outcome: SendPromptOutcome,
  failedText?: string,
  show: (problem: SendProblem | null) => void = showSendProblem,
  terminal: string = TERMINAL_NAME
): DialogSendAnswer {
  const problem = sendProblem(outcome, terminal, failedText)
  if (problem === null) return null
  if (problem.type === 'error') return { error: inlineSendError(problem) }
  show(problem)
  return null
}
