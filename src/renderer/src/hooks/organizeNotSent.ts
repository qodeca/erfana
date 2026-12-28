// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { showGlobalToast } from '../components/Toast/toastService'
import type { PromptResult } from '../utils/panelUtils'
import { SEND_ERROR_TITLE, sendProblem } from '../services/prompts/sendWords'
import { showSendProblem } from '../services/prompts/sendToast'

/** Long enough to read two short sentences. */
const NOTE_DURATION_MS = 8000

/**
 * Say that the organize prompt after an import did not go. The user asked for
 * an import, which worked, and never for a prompt: so a note that leaves on its
 * own, not the red "Prompt not sent" that stays until closed.
 *
 * @param outcome - How the send ended; absent when it never reached main
 */
export function reportOrganizeNotSent(outcome: PromptResult['outcome']): void {
  if (outcome === 'pastedEnterFailed') {
    // The text is in the terminal and waits for Enter: the usual warning
    showSendProblem(sendProblem(outcome))
    return
  }
  const noAgent = outcome === 'refusedShell' || outcome === 'noTerminal'
  showGlobalToast({
    type: 'info',
    title: SEND_ERROR_TITLE,
    message: noAgent
      ? 'The import is done. No agent is running, so none was asked to organize the file.'
      : 'The import is done, but the agent could not be asked to organize the file.',
    duration: NOTE_DURATION_MS
  })
}
