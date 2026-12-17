// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Panel utilities for opening panels and sending content
 * Provides consistent "open panel → wait → send content" workflow
 * Used by context menus and other components that need to programmatically
 * open panels and send content to them.
 *
 * Uses dependency injection for testability - accepts managers as optional
 * parameters, defaulting to Zustand store implementations.
 *
 * Error handling:
 * - Returns PromptResult with success/error information
 * - Shows toast notifications for user-facing errors
 * - Uses AppError with typed ErrorCode for structured error handling
 *
 * Every prompt goes to main's guarded `terminal:sendPrompt` (#530 slice 4):
 * main refuses a bare shell or no terminal with nothing written, pastes, and
 * presses Enter itself. `PromptResult.outcome` says how it ended; with
 * `showToast` the problem shows in the send words (T1, T2, "Prompt pasted,
 * not sent").
 */

import { PROMPT_REGISTRY } from '../prompts/registry'
import { promptRenderer } from '../prompts/renderer'
import { pickBrowserCaptureVariables } from '../prompts/browserCaptureFooter'
import { pickHtmlPreviewVariables } from '../prompts/htmlPreviewCapture'
import { UnsafeFileRefError, pickMarkdownPreviewVariables } from '../prompts/markdownPreviewCapture'
import { pickEditorVariables } from '../prompts/editorCapture'
import { composePromptTemplate } from '../prompts/previewCaptureFooter'
import { validateVariables } from '../prompts/validation'
import { createDefaultManagers } from './panelManager.factory'
import { showErrorToast } from './toastHelpers'
import { AppError, ErrorCode, ERROR_MESSAGES } from '../../../shared/errors'
import type { PromptVariables } from '../prompts/types'
import type { ITerminalManager, PanelManagers } from './panelManager.types'
import { logger } from './logger'
import { sendProblem, TERMINAL_NAME } from '../services/prompts/sendWords'
import { showSendProblem } from '../services/prompts/sendToast'
import type { SendPromptOutcome, SendPromptResponse } from '../../../shared/ipc/terminal-schema'

/**
 * Result of a prompt execution
 */
export interface PromptResult {
  success: boolean
  error?: AppError
  /**
   * Timestamp when sendToTerminal() completed (includes autoExecute delay).
   * Used to schedule forced scroll-to-bottom after prompt execution.
   */
  completionTs?: number
  /**
   * How main's prompt send ended (#530 slice 4): absent when the send never
   * reached main (unknown template, invalid variables, no ready terminal, a
   * manager without prompt sends). `success` is `outcome === 'sent'`.
   */
  outcome?: SendPromptOutcome
  /** The foreground main read, when it named one. */
  process?: string | null
}

/** Whether the prompt's text reached the terminal (sent, or pasted with Enter held back). */
export function promptDelivered(result: PromptResult): boolean {
  return result.outcome === 'sent' || result.outcome === 'pastedEnterFailed'
}

/**
 * Send a prompt through the manager's guarded prompt path; `null` when the
 * manager has none (a manager that predates #530), so the caller falls back
 * to the plain write.
 */
async function sendPromptVia(
  terminalManager: ITerminalManager,
  terminalId: string | null,
  content: string,
  submit: boolean
): Promise<SendPromptResponse | null> {
  if (!terminalManager.sendToTerminalId) return null
  if (terminalId === null) return { outcome: 'noTerminal', process: null }
  return terminalManager.sendToTerminalId(terminalId, content, { submit })
}

/** The result of a prompt send main answered; with `showToast` a problem shows in the send words. */
function promptResultOf(response: SendPromptResponse, showToast: boolean): PromptResult {
  const { outcome, process } = response
  if (showToast) showSendProblem(sendProblem(outcome, TERMINAL_NAME))
  if (outcome === 'sent') return { success: true, completionTs: Date.now(), outcome, process }
  const error = new AppError(`Prompt send ended: ${outcome}`, ErrorCode.PROMPT_SEND_FAILED)
  logger.warn(error.message)
  return { success: false, error, outcome, process, ...(outcome === 'pastedEnterFailed' ? { completionTs: Date.now() } : {}) }
}

interface SendToPanelOptions {
  panel: 'terminal'
  location: 'left' | 'right'
  content: string
  sendImmediately?: boolean
  autoExecute?: boolean
  /** Optional managers for dependency injection (testing) */
  managers?: PanelManagers
  /** Timeout for terminal readiness in ms (default: 5000) */
  terminalTimeout?: number
  /** Show toast notification on error (default: true) */
  showToast?: boolean
}

/** Default managers lazily initialized */
let defaultManagers: PanelManagers | null = null

/**
 * Get or create default managers
 * Lazily initialized to avoid importing stores at module load time
 */
function getDefaultManagers(): PanelManagers {
  if (!defaultManagers) {
    defaultManagers = createDefaultManagers()
  }
  return defaultManagers
}

/**
 * Wait for terminal to be ready (activeTerminalId set in store)
 * Uses event-based waiting if available (preferred), falls back to polling.
 *
 * @param terminalManager - Terminal manager to check readiness
 * @param timeoutMs - Maximum time to wait (default 5000ms)
 * @param intervalMs - Polling interval for fallback (default 50ms)
 * @returns true if terminal is ready, false if timed out
 */
export async function waitForTerminalReady(
  terminalManager: ITerminalManager,
  timeoutMs = 5000,
  intervalMs = 50
): Promise<boolean> {
  // Prefer event-based waiting (more efficient, immediate response)
  if (terminalManager.waitForReady) {
    return terminalManager.waitForReady(timeoutMs)
  }

  // Fallback to polling for backwards compatibility
  const startTime = Date.now()

  while (Date.now() - startTime < timeoutMs) {
    if (terminalManager.isReady()) {
      return true
    }
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }

  logger.warn(`Terminal readiness timeout after ${timeoutMs} ms`)
  return false
}

/**
 * Opens a panel and sends content to it with proper initialization wait
 *
 * This function ensures reliable content delivery by:
 * 1. Opening the target panel
 * 2. Polling until terminal is ready (activeTerminalId set)
 * 3. Sending content using panel-specific methods
 *
 * @param options - Panel configuration
 * @returns Promise<PromptResult> - Result with success status and optional error
 *
 * @example
 * // Send text to terminal
 * const result = await openPanelAndSendContent({
 *   panel: 'terminal',
 *   location: 'right',
 *   content: 'npm install'
 * })
 * if (!result.success) {
 *   console.error(result.error?.message)
 * }
 */
export async function openPanelAndSendContent({
  panel,
  location,
  content,
  autoExecute = false,
  managers,
  terminalTimeout = 5000,
  showToast = true
}: SendToPanelOptions): Promise<PromptResult> {
  // Use provided managers or get defaults
  const { panelManager, terminalManager } = managers ?? getDefaultManagers()

  // Open panel
  panelManager.setActivePanel(panel, location)

  // Send content based on panel type
  if (panel === 'terminal') {
    // Wait for terminal to be ready (polls until activeTerminalId is set)
    const isReady = await waitForTerminalReady(terminalManager, terminalTimeout)
    if (!isReady) {
      const error = new AppError(
        'Terminal failed to initialize within timeout',
        ErrorCode.PROMPT_TERMINAL_TIMEOUT
      )
      logger.error(error.message)
      if (showToast) {
        showErrorToast('Terminal Error', ERROR_MESSAGES[ErrorCode.PROMPT_TERMINAL_TIMEOUT])
      }
      return { success: false, error }
    }

    // Debug logging for issue #41
    logger.info(`openPanelAndSendContent: sending with autoExecute=${autoExecute}`)
    const active = terminalManager.getActiveTerminalId?.() ?? null
    const response = await sendPromptVia(terminalManager, active, content, autoExecute)
    if (response !== null) return promptResultOf(response, showToast)
    const sent = await terminalManager.sendToTerminal(content, autoExecute)
    if (!sent) {
      const error = new AppError(
        'Failed to send content to terminal',
        ErrorCode.PROMPT_SEND_FAILED
      )
      logger.error(error.message)
      if (showToast) {
        showErrorToast('Terminal Error', ERROR_MESSAGES[ErrorCode.PROMPT_SEND_FAILED])
      }
      return { success: false, error }
    }

    // Capture completion timestamp for scroll scheduling (issue #52)
    const completionTs = Date.now()

    return { success: true, completionTs }
  }

  return { success: false }
}

interface ExecutePromptOptions {
  /** Optional managers for dependency injection (testing) */
  managers?: PanelManagers
  /** Timeout for terminal readiness in ms (default: 5000) */
  terminalTimeout?: number
  /** Show toast notification on error (default: true) */
  showToast?: boolean
  /**
   * Send to this terminal instead of the active one. The send never waits for
   * a terminal and never opens one: an unknown or closed id fails. The text is
   * stripped of control characters except line breaks and sent as one
   * bracketed paste; whether Enter follows is `submit`'s call.
   */
  terminalId?: string
  /**
   * Open the terminal panel before sending (default: true). With `false` the
   * panel is left as it is and no terminal is waited for or opened.
   */
  openPanel?: boolean
  /**
   * After a successful send, show the terminal panel if it is hidden, without
   * moving keyboard focus (025-FR-060).
   */
  reveal?: 'withoutFocus'
  /**
   * With `terminalId`: press Enter after the paste (default: the template's
   * `autoExecute`, else true). Every built-in prompt submits, the HTML
   * preview's included (#530 UAT 9; D33 retired by the owner, D9).
   */
  submit?: boolean
}

interface SendToTargetOptions {
  content: string
  autoExecute: boolean
  terminalId?: string
  submit: boolean
  openPanel: boolean
  reveal?: 'withoutFocus'
  managers?: PanelManagers
  showToast: boolean
}

/**
 * Send to a named terminal, or to the active one without waiting for it.
 * Used when `executePromptTemplate` gets any of `terminalId`, `openPanel: false`
 * or `reveal`; every other call keeps the `openPanelAndSendContent` path.
 */
async function sendToTargetTerminal({
  content,
  autoExecute,
  terminalId,
  submit,
  openPanel,
  reveal,
  managers,
  showToast
}: SendToTargetOptions): Promise<PromptResult> {
  const { panelManager, terminalManager } = managers ?? getDefaultManagers()

  if (openPanel) {
    panelManager.setActivePanel('terminal', 'right')
  }

  const target = terminalId ?? terminalManager.getActiveTerminalId?.() ?? null
  const response = await sendPromptVia(terminalManager, target, content, terminalId !== undefined ? submit : autoExecute)
  if (response !== null) {
    // setActivePanel only changes which sidebar panel shows; it never moves
    // keyboard focus, so the browser tab keeps it.
    if (reveal === 'withoutFocus' && (response.outcome === 'sent' || response.outcome === 'pastedEnterFailed')) {
      panelManager.setActivePanel('terminal', 'right')
    }
    return promptResultOf(response, showToast)
  }
  // A manager without prompt sends: a named terminal cannot be reached
  const sent = terminalId === undefined && (await terminalManager.sendToTerminal(content, autoExecute))

  if (!sent) {
    const error = new AppError('Failed to send content to terminal', ErrorCode.PROMPT_SEND_FAILED)
    logger.error(error.message)
    if (showToast) {
      showErrorToast('Terminal Error', ERROR_MESSAGES[ErrorCode.PROMPT_SEND_FAILED])
    }
    return { success: false, error }
  }

  // setActivePanel only changes which sidebar panel shows; it never moves
  // keyboard focus, so the browser tab keeps it.
  if (reveal === 'withoutFocus') {
    panelManager.setActivePanel('terminal', 'right')
  }

  return { success: true, completionTs: Date.now() }
}

/** The variables a template is rendered with: the allow-listed ones for a capture template, else all of them. */
function renderVariablesFor(
  config: {
    browserCapture?: boolean
    htmlPreviewCapture?: boolean
    markdownPreviewCapture?: boolean
    editorCapture?: boolean
    mutatesDocument?: boolean
  },
  variables: PromptVariables
): PromptVariables {
  if (config.browserCapture) return pickBrowserCaptureVariables(variables)
  if (config.htmlPreviewCapture) return pickHtmlPreviewVariables(variables)
  if (config.markdownPreviewCapture) {
    return pickMarkdownPreviewVariables(variables, undefined, { mutatesDocument: config.mutatesDocument === true })
  }
  if (config.editorCapture) return pickEditorVariables(variables, undefined, { mutatesDocument: config.mutatesDocument === true })
  return variables
}

/**
 * Execute a prompt template with variables
 * Centralized function for executing prompts from any trigger (context menu, button, keyboard shortcut)
 *
 * @param promptId - The prompt template ID from PROMPT_REGISTRY
 * @param variables - Variables to pass to the template renderer
 * @param options - Optional configuration including managers for DI
 * @returns Promise<PromptResult> - Result with success status and optional error
 *
 * @example
 * // Execute a prompt from a button click
 * const result = await executePromptTemplate('mermaid-bug-report', {
 *   mermaidError: 'Parse error',
 *   mermaidCode: 'graph TD...',
 *   filePath: '/path/to/file.md'
 * })
 * if (!result.success) {
 *   console.error(result.error?.message)
 * }
 */
export async function executePromptTemplate(
  promptId: string,
  variables: PromptVariables,
  options?: ExecutePromptOptions
): Promise<PromptResult> {
  const showToast = options?.showToast ?? true

  // Get prompt configuration from registry
  const config = PROMPT_REGISTRY[promptId]
  if (!config) {
    const error = new AppError(
      `Prompt template not found: ${promptId}`,
      ErrorCode.PROMPT_NOT_FOUND
    )
    logger.error(error.message)
    if (showToast) {
      showErrorToast('Prompt Error', ERROR_MESSAGES[ErrorCode.PROMPT_NOT_FOUND])
    }
    return { success: false, error }
  }

  // Validate required variables are present
  const validationResult = validateVariables(promptId, variables)
  if (!validationResult.valid) {
    const error = new AppError(
      validationResult.errorMessage || 'Validation failed',
      ErrorCode.PROMPT_VALIDATION_FAILED
    )
    logger.error(error.message)
    if (showToast) {
      showErrorToast('Prompt Error', validationResult.errorMessage || ERROR_MESSAGES[ErrorCode.PROMPT_VALIDATION_FAILED])
    }
    return { success: false, error }
  }

  // Render template with variables.
  // Compose the footer onto the template BEFORE rendering so the apply footer
  // can interpolate {{fileRef}}. A browser-capture template gets only its
  // whitelisted variables, so no page-derived text can reach the prompt. An
  // HTML or Markdown preview template, and an editor template, gets the user's
  // own words, Erfana's `@` reference and one pre-built fenced block, so page,
  // document and file text is a value and never meets a template token; it
  // also gets the preview (or editor) footer.
  let renderVariables: PromptVariables
  try {
    renderVariables = renderVariablesFor(config, variables)
  } catch (cause) {
    // A mutating Markdown preview or editor prompt whose `@file:lines` reference is not safe to print (SEC-2), or
    // missing (`MissingFileRefError`): refused, in the error's own words.
    if (!(cause instanceof UnsafeFileRefError)) throw cause
    const error = new AppError(cause.message, ErrorCode.PROMPT_VALIDATION_FAILED)
    logger.error(`executePromptTemplate: refused ${promptId}, ${cause.name === 'MissingFileRefError' ? 'no file reference' : 'the file reference is not safe to send'}`)
    if (showToast) showErrorToast('Prompt Error', cause.message)
    return { success: false, error }
  }
  const renderedPrompt = promptRenderer.render(composePromptTemplate(config.template, config), renderVariables)

  // Determine target panel (Copilot removed; default to terminal)
  const targetPanel = 'terminal' as const

  // Debug logging for issue #41
  logger.info(`executePromptTemplate: promptId=${promptId}, config.autoExecute=${config.autoExecute}, typeof=${typeof config.autoExecute}`)

  // Every prompt submits unless its template says otherwise (#530 UAT 9: D33 retired)
  const autoExecute = config.autoExecute ?? true

  if (options?.terminalId !== undefined || options?.openPanel === false || options?.reveal !== undefined) {
    return await sendToTargetTerminal({
      content: renderedPrompt,
      autoExecute,
      terminalId: options.terminalId,
      submit: options.submit ?? autoExecute,
      openPanel: options.openPanel ?? true,
      reveal: options.reveal,
      managers: options.managers,
      showToast
    })
  }

  // Execute prompt by sending to target panel
  return await openPanelAndSendContent({
    panel: targetPanel,
    location: 'right',
    content: renderedPrompt,
    sendImmediately: config.sendDirectly || false,
    autoExecute,
    managers: options?.managers,
    terminalTimeout: options?.terminalTimeout,
    showToast
  })
}

/**
 * Reset default managers (for testing)
 * Call this between tests to ensure clean state
 */
export function resetDefaultManagers(): void {
  defaultManagers = null
}
