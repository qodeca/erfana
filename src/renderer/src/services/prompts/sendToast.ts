// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Shows a send's problem as a toast (#530 T1, T2, QG L3): the words from
 * `sendWords.ts`, and for T2 the "Open terminal" button, which shows the
 * terminal panel – showing it starts a terminal when it has none. A toast
 * with a button stays until it is closed (`ToastContext`).
 */
import { dismissGlobalToasts, showGlobalToast } from '../../components/Toast/toastService'
import { useActivityBarStore } from '../../stores/useActivityBarStore'
import { TOAST_DURATION } from '../../../../shared/constants'
import type { SendProblem } from './sendWords'

/** The T2 button's label. */
export const OPEN_TERMINAL_LABEL = 'Open terminal'

/** Show the terminal panel without moving keyboard focus (025-FR-060). */
export function openTerminalPanel(): void {
  useActivityBarStore.getState().setActivePanel('terminal', 'right')
}

const PROMPT_SEND_TOPIC = 'prompt-send'

/** Show `problem` as a toast; `null` (the prompt was sent) takes away the toasts of earlier problems. */
export function showSendProblem(problem: SendProblem | null): void {
  if (problem === null) {
    dismissGlobalToasts(PROMPT_SEND_TOPIC)
    return
  }
  showGlobalToast({
    title: problem.title,
    message: problem.message,
    type: problem.type,
    topic: PROMPT_SEND_TOPIC,
    duration: problem.type === 'error' ? TOAST_DURATION.ERROR : TOAST_DURATION.WARNING,
    ...(problem.action === 'openTerminal' ? { action: { label: OPEN_TERMINAL_LABEL, onClick: openTerminalPanel } } : {})
  })
}
