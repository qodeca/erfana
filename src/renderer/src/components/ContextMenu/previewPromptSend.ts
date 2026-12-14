// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The previews' prompt send (#509, plan D25, D33; QG-4a F8): one path for the
 * Markdown preview's and the HTML preview's prompt items, the same one the
 * built-in browser takes.
 *
 * - The target is the terminal store's `activeTerminalId` – the most
 *   recently focused terminal. With none, an error toast says to open one;
 *   nothing is written and no panel is opened or waited for.
 * - An HTML preview prompt carries page text, so the shell guard runs first,
 *   through the existing sender-gated `browser-tab:targetStatus` read (no
 *   new channel): a shell refuses with the browser's guard words; a wrapper
 *   or an unknown foreground asks "Send anyway?". Right before the write the
 *   foreground is read again as a send reads it (`atSend`, QG-7 SEC-1).
 *   The Markdown preview sends
 *   the user's own file and has no guard.
 * - The rendered prompt goes out as one bracketed paste with every control
 *   character stripped (`sendToTerminalId`), with no panel switch before it;
 *   Enter follows only when the template's `autoExecute` says so – never for
 *   an HTML preview prompt. After a send the terminal panel shows without
 *   taking focus, and the tab's polite region says "Sent {action} to {terminal}".
 */
import { getPrompt } from '../../prompts/registry'
import type { PromptVariables } from '../../prompts/types'
import { executePromptTemplate, type PromptResult } from '../../utils/panelUtils'
import { showErrorToast } from '../../utils/toastHelpers'
import { useTerminalStore } from '../../stores/useTerminalStore'
import { browserTabGateway } from '../../services/browserTabGateway'
import { guardBanner, TERMINAL_NAME } from '../terminalTarget/targetWords'
import { sentAnnouncement } from '../../../../shared/selectMode/selectModeCopy'
import { ERROR_MESSAGES, ErrorCode } from '../../../../shared/errors'
import type { TargetStatusResponse } from '../../../../shared/ipc/browser-tab-schema'
import type { ConfirmDialogConfig } from '../Dialog/types'
import { logger } from '../../utils/logger'

/** The toast title of a send that could not go. */
export const SEND_ERROR_TITLE = 'Prompt not sent'

/** The toast when the foreground changed between the guard and the send and the user was not asked about it (QG-7 SEC-1). */
export const TARGET_CHANGED_TEXT = `${TERMINAL_NAME} changed before the send, and it may not be your agent. Nothing was sent – send again to check it.`

/** The area whose prompts carry page text and so pass the shell guard first. */
const GUARDED_AREA = 'html-preview'

/** How a preview prompt send ended. */
export type PreviewPromptOutcome = 'sent' | 'noTerminal' | 'refused' | 'cancelled' | 'failed'

/** What the send needs from the app; the defaults are the real stores and services. */
export interface PreviewPromptSendDeps {
  readonly activeTerminalId: () => string | null
  /** The foreground read; `atSend` reads it as a send does, right before the write (QG-7 SEC-1). */
  readonly targetStatus: (terminalId: string, options?: { readonly atSend: true }) => Promise<TargetStatusResponse>
  readonly execute: typeof executePromptTemplate
  readonly showError: (title: string, message: string) => void
}

/** One send. */
export interface PreviewPromptSendRequest {
  readonly promptId: string
  readonly variables: PromptVariables
  /** Asks the user "Send anyway?" (`showConfirm` from `useDialog`); true to send. */
  readonly confirm: (config: Omit<ConfirmDialogConfig, 'id'>) => Promise<boolean>
  /** Says a sentence in the tab's polite region. */
  readonly announce: (text: string) => void
}

const DEFAULT_DEPS: PreviewPromptSendDeps = {
  activeTerminalId: () => useTerminalStore.getState().activeTerminalId,
  targetStatus: (terminalId, options) => browserTabGateway.targetStatus(terminalId, options),
  execute: executePromptTemplate,
  showError: showErrorToast
}

/** A prompt's label as an action's name: "Ask…" says "Ask". */
function actionName(label: string): string {
  return label.replace(/…$/, '')
}

/** The guard's foreground read; an unreadable one counts as unknown, so the user is asked. */
async function readForeground(deps: PreviewPromptSendDeps, terminalId: string, atSend = false): Promise<Pick<TargetStatusResponse, 'kind' | 'process'>> {
  try {
    const { kind, process } = await (atSend ? deps.targetStatus(terminalId, { atSend: true }) : deps.targetStatus(terminalId))
    return { kind, process }
  } catch (error) {
    logger.warn('Preview prompt: target status failed', { error: error instanceof Error ? error.message : String(error) })
    return { kind: 'unknown', process: null }
  }
}

/**
 * The shell guard (D25): `null` when the send may go, else how it ended.
 *
 * The first read decides whether to refuse or ask; a second, send-time read
 * (`atSend`) follows any question, right before the write, because the
 * foreground can change while the user reads it (QG-7 SEC-1). At send a shell
 * always refuses; a wrapper or an unknown foreground goes only when the user
 * already said "Send anyway" – a terminal that stopped being an agent since
 * the first read refuses rather than asking again.
 */
async function passesGuard(deps: PreviewPromptSendDeps, terminalId: string, request: PreviewPromptSendRequest): Promise<PreviewPromptOutcome | null> {
  const first = await readForeground(deps, terminalId)
  if (first.kind === 'shell') return refuse(deps, first.process)
  const confirmed =
    first.kind !== 'agent' &&
    (await request.confirm({ title: 'Send anyway?', message: guardBanner(first.kind, TERMINAL_NAME, first.process).text, confirmLabel: 'Send anyway' }))
  if (first.kind !== 'agent' && !confirmed) return 'cancelled'
  const atSend = await readForeground(deps, terminalId, true)
  if (atSend.kind === 'shell') return refuse(deps, atSend.process)
  if (atSend.kind === 'agent' || confirmed) return null
  deps.showError(SEND_ERROR_TITLE, TARGET_CHANGED_TEXT)
  return 'refused'
}

/** A shell in front: the browser's guard words, nothing sent. */
function refuse(deps: PreviewPromptSendDeps, process: string | null): PreviewPromptOutcome {
  deps.showError(SEND_ERROR_TITLE, guardBanner('shell', TERMINAL_NAME, process).text)
  return 'refused'
}

/**
 * Send one preview prompt to the most recently focused terminal.
 *
 * @param request - The prompt, its variables, and the tab's confirm and announce.
 * @param deps - The stores and services; the real ones by default.
 * @returns How the send ended. Every outcome but `sent` and `cancelled` has shown its toast.
 */
export async function sendPreviewPrompt(request: PreviewPromptSendRequest, deps: PreviewPromptSendDeps = DEFAULT_DEPS): Promise<PreviewPromptOutcome> {
  const config = getPrompt(request.promptId)
  // An unknown prompt stops here: the guard is chosen by the prompt's area,
  // so without its config the send would otherwise skip it (QG-8 A10).
  if (config === null) {
    deps.showError(SEND_ERROR_TITLE, ERROR_MESSAGES[ErrorCode.PROMPT_NOT_FOUND])
    return 'failed'
  }
  const terminalId = deps.activeTerminalId()
  if (terminalId === null) {
    deps.showError(SEND_ERROR_TITLE, guardBanner('noTerminal', null, null).text)
    return 'noTerminal'
  }
  if (config.area === GUARDED_AREA) {
    const stopped = await passesGuard(deps, terminalId, request)
    if (stopped !== null) return stopped
  }
  const result: PromptResult = await deps.execute(request.promptId, request.variables, {
    terminalId,
    openPanel: false,
    reveal: 'withoutFocus',
    showToast: false,
    submit: config.autoExecute ?? false
  })
  if (!result.success) {
    deps.showError(SEND_ERROR_TITLE, ERROR_MESSAGES[result.error?.code ?? ErrorCode.PROMPT_SEND_FAILED])
    return 'failed'
  }
  request.announce(sentAnnouncement(actionName(config.label), TERMINAL_NAME))
  return 'sent'
}
