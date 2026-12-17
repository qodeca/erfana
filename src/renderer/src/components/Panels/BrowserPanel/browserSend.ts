// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Sending a held capture to the agent (spec 025, 025-FR-031, 025-FR-032,
 * 025-FR-046, 025-FR-060, 025-FR-061; solution design § 6.2 and § 9.3;
 * commit 19) – the capture transport of the guarded send (#530 slice 4; the
 * text transport is `services/prompts/guardedPromptSend.ts`, same outcomes).
 *
 * 1. **No terminal** – the guard's `noTerminal`, without asking main.
 * 2. **`writeCapture`** – main runs the one guard rule first (only a bare
 *    shell or no terminal refuses) and writes nothing when it refuses
 *    (`{ guard }`); otherwise it writes the context file, the screenshot and
 *    the crop and answers their project-relative paths.
 * 3. **The prompt** – the action's template (`browser-explain`, …) through
 *    `executePromptTemplate` to the chosen terminal: `@` file references, the
 *    user's instruction and the fenced "where to look" block (page URL,
 *    element, position – page text only inside its ERFANA-UNTRUSTED fence). Main's
 *    `terminal:sendPrompt` reads the foreground again, pastes once and
 *    presses Enter itself – the renderer never writes Enter (QG A8).
 * 4. **Refused or failed at the prompt** (nothing was pasted) deletes the
 *    files just written (`discardCaptureFiles`); the capture stays held for a
 *    retry (025-FR-046).
 * 5. **Pasted, Enter held back** keeps the files – the pasted text names them –
 *    and closes the pick as sent; the caller shows "Prompt pasted, not sent".
 * 6. **Success** tells main `closePick` with `sent`: pick mode ends, the page
 *    unfreezes and the capture is released (025-FR-032).
 *
 * Toasts and banners are the caller's: this answers what happened.
 */
import type { CaptureGuardSchema, WriteCaptureResponse } from '../../../../../shared/ipc/browser-tab-schema'
import type { PromptVariables } from '../../../prompts/types'
import type { PromptResult } from '../../../utils/panelUtils'
import { outcomeOf } from '../../../services/prompts/guardedPromptSend'
import { buildBrowserCaptureWhere } from '../../../prompts/browserCaptureWhere'
import type { z } from 'zod'

/** The four web actions (025-FR-030). */
export type SendAction = 'explain' | 'ask' | 'change' | 'prompt'

/** The action's name as the send notice says it ("Sent Explain to …", deck *Send notice*). */
export const ACTION_NAMES: Readonly<Record<SendAction, string>> = Object.freeze({
  explain: 'Explain',
  ask: 'Ask',
  change: 'Change',
  prompt: 'Prompt'
})

export type CaptureGuard = z.infer<typeof CaptureGuardSchema>

/** One send. */
export interface SendRequest {
  readonly tabId: string
  readonly captureId: string
  /** The target terminal, or `null` when none is open. */
  readonly terminalId: string | null
  /** The target's name, for the failure reason. */
  readonly terminalName: string
  readonly action: SendAction
  /** The dialog's instruction; `''` for Explain. */
  readonly instruction: string
}

/** What a send came to. `pasted`: the prompt is in the terminal but Enter did not go (QG L3). */
export type SendOutcome =
  | { readonly kind: 'sent' | 'pasted'; readonly contextPath: string }
  | { readonly kind: 'guard'; readonly guard: CaptureGuard }
  | { readonly kind: 'failed'; readonly reason: string }

/** What the send needs from the window. */
export interface SendDeps {
  readonly writeCapture: (request: { tabId: string; captureId: string; terminalId: string }) => Promise<WriteCaptureResponse>
  readonly discardCaptureFiles: (tabId: string, captureId: string) => Promise<unknown>
  readonly closeSent: (tabId: string, captureId: string) => Promise<unknown>
  readonly executePrompt: (promptId: string, variables: PromptVariables, terminalId: string) => Promise<PromptResult>
}

/** The template of each action (`prompts/templates/browser-*.md`). */
export function templateOf(action: SendAction): string {
  return `browser-${action}`
}

/**
 * Send the held capture with `request.action`.
 *
 * @param deps - {@link SendDeps}
 * @param request - {@link SendRequest}
 * @returns {@link SendOutcome}; never rejects
 */
export async function sendCapture(deps: SendDeps, request: SendRequest): Promise<SendOutcome> {
  const { tabId, captureId, terminalId } = request
  if (terminalId === null) return { kind: 'guard', guard: { kind: 'noTerminal', process: null } }
  let written: WriteCaptureResponse
  try {
    written = await deps.writeCapture({ tabId, captureId, terminalId })
  } catch {
    return { kind: 'failed', reason: "Erfana couldn't save the capture files" }
  }
  if ('guard' in written) return { kind: 'guard', guard: written.guard }
  if ('error' in written) return { kind: 'failed', reason: written.error }
  const variables: PromptVariables = {
    selectedText: '',
    filePath: '',
    fullDocument: '',
    userInput: request.instruction,
    contextRef: `@${written.paths.context}`,
    screenshotRef: `@${written.paths.screenshot}`,
    cropRef: `@${written.paths.crop}`,
    ...(written.where === undefined ? {} : { browserWhere: buildBrowserCaptureWhere(written.where) })
  }
  let result: PromptResult
  try {
    result = await deps.executePrompt(templateOf(request.action), variables, terminalId)
  } catch {
    result = { success: false }
  }
  const outcome = outcomeOf(result)
  if (outcome === 'sent' || outcome === 'pastedEnterFailed') {
    // The pasted text names the files: they stay, and the pick closes as sent either way.
    await deps.closeSent(tabId, captureId).catch(() => undefined)
    return { kind: outcome === 'sent' ? 'sent' : 'pasted', contextPath: written.paths.context }
  }
  // Nothing was pasted: the files go, the capture stays held for a retry (025-FR-046).
  await deps.discardCaptureFiles(tabId, captureId).catch(() => undefined)
  if (outcome === 'refusedShell') return { kind: 'guard', guard: { kind: 'shell', process: result.process ?? null } }
  if (outcome === 'noTerminal') return { kind: 'guard', guard: { kind: 'noTerminal', process: null } }
  return { kind: 'failed', reason: `Erfana couldn't type into ${request.terminalName}` }
}
