// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Every built-in prompt command submits itself (#449; #530 slice 4).
 *
 * Runs each prompt in the real registry through the path a preview or editor
 * context menu uses – executePromptTemplate → openPanelAndSendContent →
 * terminal manager → the real terminal store – with only the IPC mocked, and
 * checks that each one reaches main's `terminal:sendPrompt` exactly once with
 * `submit: true`. Main pastes and presses Enter itself; its timing is pinned
 * in `src/main/services/terminal/promptSend.test.ts`. The renderer writes
 * neither the paste nor Enter. TerminalPanelHandler.send (the panel-handler
 * path) is checked the same way.
 *
 * The HTML preview's prompts are no longer the exception: D33 is retired
 * (#530 UAT 9) and they submit like the rest.
 *
 * Split from panelUtils.test.ts, which mocks the registry at module scope
 * (docs/windows/contributing.md § Test-file split policy).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { executePromptTemplate } from './panelUtils'
import { TerminalPanelHandler } from './terminalPanelHandler'
import type { PanelManagers } from './panelManager.types'
import { getAllPrompts } from '../prompts/registry'
import { promptRenderer } from '../prompts/renderer'
import { mockPromptVariables } from '../prompts/__test-utils__/fixtures'
import { createTerminalStore } from '../stores/useTerminalStore'
import type { ITerminalOperations } from '../interfaces/ITerminalOperations'

vi.mock('./toastHelpers', () => ({ showErrorToast: vi.fn() }))
vi.mock('../services/prompts/sendToast', () => ({ showSendProblem: vi.fn() }))

const mockWrite = vi.fn()
const mockSendPrompt = vi.fn<ITerminalOperations['sendPrompt']>()
const terminalStore = createTerminalStore({ write: mockWrite, sendPrompt: mockSendPrompt })

/** Managers backed by the real terminal store, as createDefaultManagers wires them. */
const managers: PanelManagers = {
  panelManager: { setActivePanel: vi.fn() },
  terminalManager: {
    isReady: () => terminalStore.getState().activeTerminalId !== null,
    getActiveTerminalId: () => terminalStore.getState().activeTerminalId,
    sendToTerminal: (content, autoExecute) => terminalStore.getState().sendToTerminal(content, autoExecute),
    sendToTerminalId: (terminalId, content, options) => terminalStore.getState().sendToTerminalId(terminalId, content, options)
  }
}
/** A long, multi-line selection, as in the issue. */
const longSelection = Array.from({ length: 120 }, (_, i) => `Selected line ${i + 1}.`).join('\n')

/** Every variable any built-in prompt requires (prompts/validation.ts). */
const variables = mockPromptVariables({
  selectedText: longSelection,
  userInput: 'Make it shorter',
  diagramType: 'flowchart',
  mermaidCode: 'graph TD\n  A-->B',
  mermaidError: 'Parse error on line 2',
  userInstruction: 'Add a node C',
  targetDirection: 'LR',
  directionLabel: 'Left to Right',
  importedFilePath: '/Users/test/project/imported.md',
  // The browser prompts (spec 025) reference a page capture
  contextRef: '@.erfana/browser/captures/20261103-101500Z-0a1b2c3d.md',
  screenshotRef: '@.erfana/browser/captures/20261103-101500Z-0a1b2c3d.png',
  // The HTML preview prompts (#509) reference a picked element
  domPath: 'html:nth-of-type(1) > body:nth-of-type(1) > p:nth-of-type(1)',
  outerHtmlExcerpt: '<p>Hello</p>'
})

const allPrompts = getAllPrompts()
const htmlPreviewPrompts = allPrompts.filter((p) => p.area === 'html-preview')

describe('built-in prompt commands are sent with Enter, by main (#449, #530)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSendPrompt.mockResolvedValue({ outcome: 'sent', process: 'claude' })
    terminalStore.setState({ activeTerminalId: 'term1' })
  })

  it('has autoExecute on for every prompt in the registry, the HTML preview\'s included (D33 retired)', () => {
    expect(allPrompts.length).toBeGreaterThan(0)
    expect(allPrompts.filter((p) => p.autoExecute !== true).map((p) => p.id)).toEqual([])
    expect(htmlPreviewPrompts.map((p) => p.id).sort()).toEqual(['html-preview-ask', 'html-preview-change', 'html-preview-explain', 'html-preview-prompt'])
  })

  it.each(htmlPreviewPrompts.map((p) => [p.id]))(
    '"%s" via the previews\' send options: one sendPrompt with submit, to the named terminal',
    async (promptId) => {
      const result = await executePromptTemplate(promptId, variables, {
        managers,
        terminalId: 'term1',
        openPanel: false,
        reveal: 'withoutFocus',
        showToast: false
      })
      expect(result).toMatchObject({ success: true, outcome: 'sent' })
      expect(mockSendPrompt).toHaveBeenCalledTimes(1)
      expect(mockSendPrompt.mock.calls[0][0]).toMatchObject({ terminalId: 'term1', submit: true })
      expect(mockWrite).not.toHaveBeenCalled()
    }
  )

  it.each(allPrompts.map((p) => [p.id]))(
    '"%s" via executePromptTemplate: one sendPrompt with submit, no renderer write',
    async (promptId) => {
      const result = await executePromptTemplate(promptId, variables, { managers, showToast: false })
      expect(result).toMatchObject({ success: true })
      expect(mockSendPrompt).toHaveBeenCalledTimes(1)
      expect(mockSendPrompt.mock.calls[0][0]).toMatchObject({ terminalId: 'term1', submit: true })
      expect(mockSendPrompt.mock.calls[0][0].text.trim()).not.toBe('')
      expect(mockWrite).not.toHaveBeenCalled()
    }
  )

  it.each(allPrompts.map((p) => [p.id]))(
    '"%s" via TerminalPanelHandler.send: one sendPrompt with submit',
    async (promptId) => {
      const config = allPrompts.find((p) => p.id === promptId)!
      const content = promptRenderer.render(config.template, variables)
      const handler = new TerminalPanelHandler(managers)

      await expect(handler.send({ content, location: 'right', autoExecute: config.autoExecute, showToast: false })).resolves.toEqual({ success: true })
      expect(mockSendPrompt).toHaveBeenCalledExactlyOnceWith({ terminalId: 'term1', text: content, submit: true })
      expect(mockWrite).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['refusedShell', 'zsh'],
    ['noTerminal', null],
    ['pastedEnterFailed', 'node'],
    ['failed', null]
  ] as const)('reports main\'s %s as not successful, with the outcome', async (outcome, process) => {
    mockSendPrompt.mockResolvedValue({ outcome, process })
    const result = await executePromptTemplate('explain', variables, { managers, showToast: false })
    expect(result).toMatchObject({ success: false, outcome, process })
  })

  it('reports failure when the IPC call rejects', async () => {
    mockSendPrompt.mockRejectedValue(new Error('ipc'))
    const result = await executePromptTemplate('explain', variables, { managers, showToast: false })
    expect(result).toMatchObject({ success: false, outcome: 'failed' })
  })
})
