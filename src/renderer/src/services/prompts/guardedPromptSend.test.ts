// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The text prompt send (#530 slice 4; replaces `previewPromptSend.test.ts`):
 * no renderer guard, main decides; T1/T2 words; wrapper and unknown send;
 * "pasted, not sent" for a held-back Enter.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PromptResult } from '../../utils/panelUtils'
import { AppError, ERROR_MESSAGES, ErrorCode } from '../../../../shared/errors'

vi.mock('../../utils/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
const gateway = vi.hoisted(() => ({ targetStatus: vi.fn() }))
vi.mock('../browserTabGateway', () => ({ browserTabGateway: gateway }))

import { dialogAnswerOf, failedTextOf, outcomeOf, sendTextPrompt, sendTextPromptFromDialog, type TextPromptDeps } from './guardedPromptSend'

function deps(result: PromptResult | Error = { success: true, outcome: 'sent', process: 'node' }, terminalId: string | null = 'terminal-1') {
  return {
    activeTerminalId: vi.fn(() => terminalId),
    execute: vi.fn(async () => {
      if (result instanceof Error) throw result
      return result
    }),
    showProblem: vi.fn()
  } satisfies TextPromptDeps
}

const VARIABLES = { selectedText: '', filePath: '/p/index.html', fullDocument: '', domPath: 'html > body' }

describe('sendTextPrompt', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends through main with the browser\'s options and reads no status in the renderer', async () => {
    const d = deps()
    expect(await sendTextPrompt({ promptId: 'html-preview-explain', variables: VARIABLES }, d)).toEqual({ outcome: 'sent', process: 'node' })
    expect(d.execute).toHaveBeenCalledExactlyOnceWith('html-preview-explain', VARIABLES, {
      terminalId: 'terminal-1',
      openPanel: false,
      reveal: 'withoutFocus',
      showToast: false
    })
    expect(d.showProblem).toHaveBeenCalledWith(null)
    expect(gateway.targetStatus).not.toHaveBeenCalled()
  })

  it('T2: no terminal – nothing executed, the toast with Open terminal', async () => {
    const d = deps(undefined, null)
    expect((await sendTextPrompt({ promptId: 'explain', variables: VARIABLES }, d)).outcome).toBe('noTerminal')
    expect(d.execute).not.toHaveBeenCalled()
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ message: 'No terminal is open. Open one, start your agent, then send again.', action: 'openTerminal' }))
  })

  it('T1: main refused a bare shell – "Prompt not sent"', async () => {
    const d = deps({ success: false, outcome: 'refusedShell', process: 'zsh' })
    expect(await sendTextPrompt({ promptId: 'html-preview-ask', variables: VARIABLES }, d)).toEqual({ outcome: 'refusedShell', process: 'zsh' })
    expect(d.showProblem).toHaveBeenCalledWith({
      type: 'error',
      title: 'Prompt not sent',
      message: 'Terminal shows a shell with nothing running. Start your agent there, then send again.'
    })
  })

  it('main\'s noTerminal (the terminal closed) is T2 too', async () => {
    const d = deps({ success: false, outcome: 'noTerminal', process: null })
    await sendTextPrompt({ promptId: 'explain', variables: VARIABLES }, d)
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ action: 'openTerminal' }))
  })

  it('a wrapper or an unknown foreground is sent like any program: the renderer asks nothing (SEC-2)', async () => {
    for (const process of ['tmux', null]) {
      const d = deps({ success: true, outcome: 'sent', process })
      expect((await sendTextPrompt({ promptId: 'html-preview-explain', variables: VARIABLES }, d)).outcome).toBe('sent')
    }
  })

  it('QG L3: pasted with Enter held back – the warning, never "Prompt not sent"', async () => {
    const d = deps({ success: false, outcome: 'pastedEnterFailed', process: 'node' })
    expect((await sendTextPrompt({ promptId: 'explain', variables: VARIABLES }, d)).outcome).toBe('pastedEnterFailed')
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Prompt pasted, not sent' }))
  })

  it('a send that never reached main, or threw, is "Prompt not sent" with the reason', async () => {
    const d = deps({ success: false })
    expect((await sendTextPrompt({ promptId: 'explain', variables: VARIABLES }, d)).outcome).toBe('failed')
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', title: 'Prompt not sent' }))
    const thrown = deps(new Error('ipc'))
    expect((await sendTextPrompt({ promptId: 'explain', variables: VARIABLES }, thrown)).outcome).toBe('failed')
  })

  it('SEC-2: a send refused for a file name Erfana cannot put in a prompt says why, in its own words', async () => {
    const message = "This file's name has characters Erfana can't safely put in a prompt. Rename the file to change it with an agent."
    const d = deps({ success: false, error: new AppError(message, ErrorCode.PROMPT_VALIDATION_FAILED) })
    expect((await sendTextPrompt({ promptId: 'modify', variables: VARIABLES }, d)).outcome).toBe('failed')
    expect(d.showProblem).toHaveBeenCalledWith({ type: 'error', title: 'Prompt not sent', message })
  })

  it('failedTextOf: a refusal keeps its message, another failure gets its code\'s words', () => {
    expect(failedTextOf({ success: false, error: new AppError('Rename the file.', ErrorCode.PROMPT_VALIDATION_FAILED) })).toBe('Rename the file.')
    expect(failedTextOf({ success: false, error: new AppError('internal', ErrorCode.PROMPT_SEND_FAILED) })).toBe(ERROR_MESSAGES[ErrorCode.PROMPT_SEND_FAILED])
    expect(failedTextOf({ success: false })).toBe(ERROR_MESSAGES[ErrorCode.PROMPT_SEND_FAILED])
  })

  it('an unknown prompt stops before anything is sent', async () => {
    const d = deps()
    expect((await sendTextPrompt({ promptId: 'no-such-prompt', variables: VARIABLES }, d)).outcome).toBe('failed')
    expect(d.activeTerminalId).not.toHaveBeenCalled()
    expect(d.execute).not.toHaveBeenCalled()
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ title: 'Prompt not sent' }))
  })
})

describe('outcomeOf', () => {
  it('takes main\'s outcome, else sent or failed by success', () => {
    expect(outcomeOf({ success: false, outcome: 'pastedEnterFailed' })).toBe('pastedEnterFailed')
    expect(outcomeOf({ success: true })).toBe('sent')
    expect(outcomeOf({ success: false })).toBe('failed')
  })
})

describe('sendTextPromptFromDialog (#530 slice 6, #dialog-send-error)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('a sent prompt closes the dialog: no answer, no problem shown', async () => {
    const d = deps()
    expect(await sendTextPromptFromDialog({ promptId: 'html-preview-ask', variables: VARIABLES }, d)).toEqual({ outcome: 'sent', answer: null })
    expect(d.showProblem).toHaveBeenCalledWith(null)
  })

  it.each([
    ['T1 a bare shell', { success: false, outcome: 'refusedShell', process: 'zsh' } as PromptResult, 'terminal-1', 'refusedShell', 'Prompt not sent. Terminal shows a shell with nothing running. Start your agent there, then send again.'],
    ['T2 no terminal', undefined, null, 'noTerminal', 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.']
  ])('%s is the dialog\'s inline error, never a toast', async (_name, result, terminal, outcome, words) => {
    const d = deps(result, terminal)
    expect(await sendTextPromptFromDialog({ promptId: 'html-preview-ask', variables: VARIABLES }, d)).toEqual({ outcome, answer: { error: words } })
    expect(d.showProblem).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
  })

  it('a send that threw is the inline error with its reason', async () => {
    const { answer } = await sendTextPromptFromDialog({ promptId: 'html-preview-ask', variables: VARIABLES }, deps(new Error('pipe')))
    expect(answer).toEqual({ error: expect.stringMatching(/^Prompt not sent\. /) })
  })

  it('QG L3: "pasted, not sent" closes the dialog and still shows its warning toast', async () => {
    const d = deps({ success: true, outcome: 'pastedEnterFailed', process: 'node' })
    expect((await sendTextPromptFromDialog({ promptId: 'html-preview-ask', variables: VARIABLES }, d)).answer).toBeNull()
    expect(d.showProblem).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Prompt pasted, not sent' }))
  })
})

describe('dialogAnswerOf', () => {
  it('nothing for a sent prompt; the inline error for a refusal or a failure; the warning shown for a paste', () => {
    const show = vi.fn()
    expect(dialogAnswerOf('sent', undefined, show)).toBeNull()
    expect(dialogAnswerOf('noTerminal', undefined, show)).toEqual({ error: 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.' })
    expect(dialogAnswerOf('failed', 'The terminal closed.', show)).toEqual({ error: expect.stringContaining('The terminal closed.') })
    expect(show).not.toHaveBeenCalled()
    expect(dialogAnswerOf('pastedEnterFailed', undefined, show, 'Terminal 2')).toBeNull()
    expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'warning', message: expect.stringContaining('Terminal 2') }))
  })
})
