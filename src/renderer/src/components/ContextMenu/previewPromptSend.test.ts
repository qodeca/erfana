// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The previews' prompt send (#509, plan D25, D33; QG-4a F8). The real
 * registry, renderer, executePromptTemplate and terminal store run; only the
 * terminal write, the guard's foreground read and the toasts are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executePromptTemplate } from '../../utils/panelUtils'
import type { PanelManagers } from '../../utils/panelManager.types'
import { createTerminalStore, useTerminalStore } from '../../stores/useTerminalStore'
import { ENTER_NO_OUTPUT_DELAY_MS } from '../../stores/terminalInputSettle'
import type { TargetStatusResponse } from '../../../../shared/ipc/browser-tab-schema'
import { ERROR_MESSAGES, ErrorCode } from '../../../../shared/errors'
import { SEND_ERROR_TITLE, sendPreviewPrompt, TARGET_CHANGED_TEXT, type PreviewPromptSendDeps, type PreviewPromptSendRequest } from './previewPromptSend'

const gateway = vi.hoisted(() => ({ targetStatus: vi.fn() }))
const toasts = vi.hoisted(() => ({ showErrorToast: vi.fn() }))
vi.mock('../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../utils/toastHelpers', () => toasts)

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

const mockWrite = vi.fn()
const terminalStore = createTerminalStore({ write: mockWrite })
const order: string[] = []

const managers: PanelManagers = {
  panelManager: { setActivePanel: vi.fn(() => void order.push('setActivePanel')) },
  terminalManager: {
    isReady: vi.fn(() => true),
    waitForReady: vi.fn(async () => true),
    sendToTerminal: vi.fn(async () => true),
    sendToTerminalId: vi.fn(async (terminalId: string, content: string, options?: { submit?: boolean }) => {
      order.push('send')
      return terminalStore.getState().sendToTerminalId(terminalId, content, options)
    })
  }
}

const HTML_VARIABLES = {
  selectedText: '',
  fullDocument: '',
  filePath: 'site/index.html',
  domPath: 'html:nth-of-type(1) > body:nth-of-type(1) > p.lead:nth-of-type(1)',
  outerHtmlExcerpt: '<p class="lead">Hi</p>',
  userInput: 'why grey?'
}
const MARKDOWN_VARIABLES = { selectedText: 'Hello world', filePath: '/project/doc.md', fullDocument: 'Hello world', userInput: 'shorter' }

let terminalId: string | null
let foreground: TargetStatusResponse | Error
/** The send-time read's answer (`atSend`); `undefined` answers as the first read does. */
let foregroundAtSend: TargetStatusResponse | undefined
let deps: PreviewPromptSendDeps
let request: (promptId: string, variables: PreviewPromptSendRequest['variables']) => PreviewPromptSendRequest
const confirm = vi.fn(async () => true)
const announce = vi.fn()
const showError = vi.fn()

function written(): string[] {
  return mockWrite.mock.calls.map(([, data]) => String(data))
}

/** Run a send to its end, Enter wait included. */
async function send(promptId: string, variables: PreviewPromptSendRequest['variables']): Promise<string> {
  const outcome = sendPreviewPrompt(request(promptId, variables), deps)
  await vi.advanceTimersByTimeAsync(2 * ENTER_NO_OUTPUT_DELAY_MS)
  return outcome
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  order.length = 0
  mockWrite.mockResolvedValue({ success: true })
  terminalStore.getState().clearActivity('term-1')
  terminalId = 'term-1'
  foreground = { kind: 'agent', process: 'claude', fresh: true }
  foregroundAtSend = undefined
  confirm.mockImplementation(async () => {
    order.push('confirm')
    return true
  })
  deps = {
    activeTerminalId: () => terminalId,
    targetStatus: vi.fn(async (_terminalId: string, options?: { readonly atSend: true }) => {
      order.push(options?.atSend === true ? 'readAtSend' : 'read')
      if (options?.atSend === true && foregroundAtSend !== undefined) return foregroundAtSend
      if (foreground instanceof Error) throw foreground
      return foreground
    }),
    execute: (id, variables, options) => executePromptTemplate(id, variables, { ...options, managers }),
    showError
  }
  request = (promptId, variables) => ({ promptId, variables, confirm, announce })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sendPreviewPrompt', () => {
  it('no terminal: error toast, nothing sent, no panel opened', async () => {
    terminalId = null
    expect(await send('html-preview-explain', HTML_VARIABLES)).toBe('noTerminal')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, expect.stringContaining('no terminal is open'))
    expect(mockWrite).not.toHaveBeenCalled()
    expect(managers.panelManager.setActivePanel).not.toHaveBeenCalled()
    expect(deps.targetStatus).not.toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  it('never calls the open-and-wait path, and shows the terminal panel only after the send', async () => {
    expect(await send('explain', MARKDOWN_VARIABLES)).toBe('sent')
    expect(managers.terminalManager.sendToTerminal).not.toHaveBeenCalled()
    expect(managers.terminalManager.waitForReady).not.toHaveBeenCalled()
    expect(managers.terminalManager.isReady).not.toHaveBeenCalled()
    expect(order).toEqual(['send', 'setActivePanel'])
    expect(managers.panelManager.setActivePanel).toHaveBeenCalledWith('terminal', 'right')
  })

  it('sends to the most recently focused terminal', async () => {
    terminalId = 'term-9'
    await send('explain', MARKDOWN_VARIABLES)
    expect(managers.terminalManager.sendToTerminalId).toHaveBeenCalledWith('term-9', expect.any(String), { submit: true })
  })

  it('Markdown preview: no guard, and Enter follows as the template says', async () => {
    foreground = { kind: 'shell', process: 'zsh', fresh: true }
    expect(await send('explain', MARKDOWN_VARIABLES)).toBe('sent')
    expect(deps.targetStatus).not.toHaveBeenCalled()
    expect(written()).toHaveLength(2)
    expect(written()[1]).toBe('\r')
  })

  it('an excerpt holding ESC, a paste end marker and C1 characters, and the DOM path, arrive inside one bracketed paste with the controls stripped', async () => {
    const hostile = 'a\x1b[31mb' + PASTE_END + 'c\x9bd\x85e\x07'
    expect(await send('html-preview-ask', { ...HTML_VARIABLES, outerHtmlExcerpt: hostile })).toBe('sent')
    expect(written()).toHaveLength(1)
    const [paste] = written()
    expect(paste.startsWith(PASTE_START)).toBe(true)
    expect(paste.endsWith(PASTE_END)).toBe(true)
    const inner = paste.slice(PASTE_START.length, -PASTE_END.length)
    expect(/(?!\r)\p{Cc}/u.test(inner)).toBe(false)
    expect(inner).toContain('a[31mb[201~cde')
    expect(inner).toContain(HTML_VARIABLES.domPath)
  })

  it('HTML preview: pasted, never submitted by Erfana', async () => {
    await send('html-preview-explain', HTML_VARIABLES)
    expect(managers.terminalManager.sendToTerminalId).toHaveBeenCalledWith('term-1', expect.any(String), { submit: false })
    expect(written()).not.toContain('\r')
  })

  it('HTML preview, agent in front: no question asked; the foreground is read again as a send, right before the write', async () => {
    expect(await send('html-preview-explain', HTML_VARIABLES)).toBe('sent')
    expect(deps.targetStatus).toHaveBeenNthCalledWith(1, 'term-1')
    expect(deps.targetStatus).toHaveBeenNthCalledWith(2, 'term-1', { atSend: true })
    expect(confirm).not.toHaveBeenCalled()
    expect(order).toEqual(['read', 'readAtSend', 'send', 'setActivePanel'])
  })

  it('QG-7 SEC-1: an agent at the first read but a shell at send – refused with the guard words, nothing sent', async () => {
    foregroundAtSend = { kind: 'shell', process: 'zsh', fresh: true }
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('refused')
    expect(showError).toHaveBeenCalledExactlyOnceWith(SEND_ERROR_TITLE, 'No agent is running in Terminal – start your agent there, then send again.')
    expect(mockWrite).not.toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  it.each([
    ['wrapper', { kind: 'wrapper', process: 'npx', fresh: true }],
    ['unknown', { kind: 'unknown', process: null, fresh: true }]
  ] as const)('QG-7 SEC-1: an agent at the first read but %s at send, never asked about – refused, nothing sent', async (_name, atSend) => {
    foregroundAtSend = atSend
    expect(await send('html-preview-explain', HTML_VARIABLES)).toBe('refused')
    expect(showError).toHaveBeenCalledExactlyOnceWith(SEND_ERROR_TITLE, TARGET_CHANGED_TEXT)
    expect(confirm).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('QG-7 SEC-1: Send anyway, then a shell by the time the user answered – refused, nothing sent; the re-read follows the answer', async () => {
    foreground = { kind: 'wrapper', process: 'node', fresh: true }
    foregroundAtSend = { kind: 'shell', process: 'bash', fresh: true }
    expect(await send('html-preview-prompt', HTML_VARIABLES)).toBe('refused')
    expect(order).toEqual(['read', 'confirm', 'readAtSend'])
    expect(showError).toHaveBeenCalledExactlyOnceWith(SEND_ERROR_TITLE, 'No agent is running in Terminal – start your agent there, then send again.')
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('QG-7 SEC-1: Send anyway, and still a wrapper or an agent at send – sent', async () => {
    foreground = { kind: 'unknown', process: null, fresh: false }
    foregroundAtSend = { kind: 'wrapper', process: 'node', fresh: true }
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('sent')
    foregroundAtSend = { kind: 'agent', process: 'claude', fresh: true }
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('sent')
    expect(written()).toHaveLength(2)
  })

  it('QG-7 SEC-1: a cancelled question makes no send-time read', async () => {
    foreground = { kind: 'wrapper', process: 'node', fresh: true }
    confirm.mockResolvedValue(false)
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('cancelled')
    expect(deps.targetStatus).toHaveBeenCalledTimes(1)
  })

  it('QG-7 SEC-1: a failed send-time read after an agent read counts as unknown – refused, nothing sent', async () => {
    vi.mocked(deps.targetStatus)
      .mockResolvedValueOnce({ kind: 'agent', process: 'claude', fresh: true })
      .mockRejectedValueOnce(new Error('gone'))
    expect(await send('html-preview-explain', HTML_VARIABLES)).toBe('refused')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, TARGET_CHANGED_TEXT)
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('HTML preview, shell in front: refused with the guard words, nothing sent', async () => {
    foreground = { kind: 'shell', process: 'zsh', fresh: true }
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('refused')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, 'No agent is running in Terminal – start your agent there, then send again.')
    expect(confirm).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  it('HTML preview, wrapper in front: asks Send anyway? and sends on yes', async () => {
    foreground = { kind: 'wrapper', process: 'node', fresh: true }
    expect(await send('html-preview-ask', HTML_VARIABLES)).toBe('sent')
    expect(confirm).toHaveBeenCalledWith({
      title: 'Send anyway?',
      message: 'Terminal is running node – it may not be your agent. Send anyway?',
      confirmLabel: 'Send anyway'
    })
    expect(written()).toHaveLength(1)
  })

  it('HTML preview, unknown foreground: asks, and sends nothing on no', async () => {
    foreground = { kind: 'unknown', process: null, fresh: false }
    confirm.mockResolvedValue(false)
    expect(await send('html-preview-change', HTML_VARIABLES)).toBe('cancelled')
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Erfana can't tell what Terminal is running") }))
    expect(mockWrite).not.toHaveBeenCalled()
    expect(showError).not.toHaveBeenCalled()
  })

  it('HTML preview, the foreground read fails: treated as unknown, so the user is asked', async () => {
    foreground = new Error('gone')
    expect(await send('html-preview-prompt', HTML_VARIABLES)).toBe('sent')
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['html-preview-ask', HTML_VARIABLES, 'Sent Ask to Terminal'],
    ['html-preview-explain', HTML_VARIABLES, 'Sent Explain to Terminal'],
    ['explain', MARKDOWN_VARIABLES, 'Sent Explain to Terminal']
  ] as const)('%s: success announces the action and the terminal', async (promptId, variables, said) => {
    await send(promptId, variables)
    expect(announce).toHaveBeenCalledExactlyOnceWith(said)
    expect(showError).not.toHaveBeenCalled()
  })

  it('a failed write: the send-failed toast, no announcement', async () => {
    mockWrite.mockResolvedValue({ success: false, error: 'closed' })
    expect(await send('html-preview-explain', HTML_VARIABLES)).toBe('failed')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, 'Failed to send prompt to terminal')
    expect(announce).not.toHaveBeenCalled()
  })

  it('a pick with no DOM path: the validation toast, nothing sent', async () => {
    expect(await send('html-preview-explain', { ...HTML_VARIABLES, domPath: '' })).toBe('failed')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, expect.any(String))
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('an unknown prompt id: stops before the guard and the write, with the not-found failure (QG-8 A10)', async () => {
    const execute = vi.fn(deps.execute)
    deps = { ...deps, execute }
    expect(await send('no-such-prompt', HTML_VARIABLES)).toBe('failed')
    expect(showError).toHaveBeenCalledWith(SEND_ERROR_TITLE, ERROR_MESSAGES[ErrorCode.PROMPT_NOT_FOUND])
    expect(deps.targetStatus).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
    expect(announce).not.toHaveBeenCalled()
  })

  describe('default deps', () => {
    afterEach(() => useTerminalStore.setState({ activeTerminalId: null }))

    it('read the terminal store and show the app toast', async () => {
      useTerminalStore.setState({ activeTerminalId: null })
      expect(await sendPreviewPrompt(request('explain', MARKDOWN_VARIABLES))).toBe('noTerminal')
      expect(toasts.showErrorToast).toHaveBeenCalledWith(SEND_ERROR_TITLE, expect.any(String))
    })

    it('ask main for the foreground through the browser-tab gateway', async () => {
      useTerminalStore.setState({ activeTerminalId: 'term-3' })
      gateway.targetStatus.mockResolvedValue({ kind: 'shell', process: 'bash', fresh: true })
      expect(await sendPreviewPrompt(request('html-preview-explain', HTML_VARIABLES))).toBe('refused')
      expect(gateway.targetStatus).toHaveBeenCalledWith('term-3', undefined)
    })

    it('ask main for the send-time read with atSend', async () => {
      useTerminalStore.setState({ activeTerminalId: 'term-3' })
      gateway.targetStatus
        .mockResolvedValueOnce({ kind: 'agent', process: 'claude', fresh: true })
        .mockResolvedValueOnce({ kind: 'shell', process: 'bash', fresh: true })
      expect(await sendPreviewPrompt(request('html-preview-explain', HTML_VARIABLES))).toBe('refused')
      expect(gateway.targetStatus).toHaveBeenNthCalledWith(2, 'term-3', { atSend: true })
    })
  })
})
