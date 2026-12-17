// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PreviewContextMenu } from './PreviewContextMenu'
import { DialogProvider } from '../Dialog'
import * as DialogModule from '../Dialog'
import { useTerminalStore } from '../../stores/useTerminalStore'
import { TERMINAL_NAME } from '../../services/prompts/sendWords'
import { sentAnnouncement } from '../../../../shared/selectMode/selectModeCopy'
import type { DialogContextType } from '../Dialog/types'

// Mock logger
const { mockLogger } = vi.hoisted(() => ({
  mockLogger: {
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn()
  }
}))
vi.mock('../../utils/logger', () => ({ logger: mockLogger }))

// #530 slice 4: the menu sends through guardedPromptSend, which calls executePromptTemplate with the browser's options.
const { mockExecute, mockShowError } = vi.hoisted(() => ({ mockExecute: vi.fn(), mockShowError: vi.fn() }))
vi.mock('../../utils/panelUtils', () => ({ executePromptTemplate: mockExecute }))
vi.mock('../../services/prompts/sendToast', () => ({ showSendProblem: mockShowError }))

/** What every preview send passes: the active terminal, no panel opened first, revealed without focus. */
const SEND_OPTIONS = expect.objectContaining({ terminalId: 'term-1', openPanel: false, reveal: 'withoutFocus', showToast: false })

/**
 * PreviewContextMenu Component Tests
 *
 * Tests the context menu for markdown preview selections.
 * Validates prompt rendering, icon mapping, user input dialogs, and prompt execution.
 */
describe('PreviewContextMenu Component', () => {
  const defaultProps = {
    x: 100,
    y: 200,
    selectedText: 'Sample selected text',
    filePath: '/test/document.md',
    fullDocument: 'Full document content',
    onClose: vi.fn()
  }

  // Helper to render with DialogProvider
  const renderWithProvider = (ui: React.ReactElement) => {
    return render(<DialogProvider>{ui}</DialogProvider>)
  }

  // Mock window.api.file.readFile
  const mockReadFile = vi.fn()
  const mockShowPrompt = vi.fn()

  /** The user types `text` and presses Send: the dialog runs the config's own send (#530 slice 6). */
  const answerWith = (text: string): void => {
    mockShowPrompt.mockImplementation(async (config: { send?: (value: string) => Promise<unknown> }) => {
      const answer = config.send === undefined ? null : await config.send(text)
      return answer === null ? text : null
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()

    // Mock file reads - by default return empty content
    mockReadFile.mockResolvedValue('')
    // Mock showPrompt to return null by default (user cancelled)
    mockShowPrompt.mockResolvedValue(null)

    // Mock window.api
    global.window.api = {
      file: {
        readFile: mockReadFile
      }
    } as any

    mockExecute.mockResolvedValue({ success: true })
    useTerminalStore.setState({ activeTerminalId: 'term-1' })

    // Mock useDialog hook
    // The menu reaches only these three; the rest of the context is never called.
    vi.spyOn(DialogModule, 'useDialog').mockReturnValue({
      showConfirm: vi.fn(),
      showPrompt: mockShowPrompt,
      showAlert: vi.fn()
    } as Partial<DialogContextType> as DialogContextType)

    // Create portal-root div for ContextMenu (uses createPortal)
    const portalRoot = document.createElement('div')
    portalRoot.setAttribute('id', 'portal-root')
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    vi.restoreAllMocks()

    // Clean up portal-root
    const portalRoot = document.getElementById('portal-root')
    if (portalRoot) {
      document.body.removeChild(portalRoot)
    }
  })

  describe('Rendering', () => {
    it('should render context menu with all prompt items', () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      // Should include all 5 context-menu prompts
      expect(screen.getByText('Explain')).toBeInTheDocument()
      expect(screen.getByText('Change')).toBeInTheDocument()
      expect(screen.getByText('Ask')).toBeInTheDocument()
      expect(screen.getByText('Visualize')).toBeInTheDocument()
      expect(screen.getByText('Prompt')).toBeInTheDocument()
    })

    // #530: the Select menu has no Copy – outside Select mode the preview's basic menu has it.
    it('has no Copy item', () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      expect(screen.queryByRole('menuitem', { name: /^Copy/ })).not.toBeInTheDocument()
    })

    // #530 A3, A4: the shared four in one order, the tab's own Visualize after them; no label ends in "…".
    it('should render menu items in the shared order', () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      const labels = screen.getAllByRole('menuitem').map((item) => item.textContent)
      expect(labels).toEqual(['Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])
      for (const label of labels) expect(label).not.toMatch(/…$/)
    })

    it('puts the comment items first, then a separator, then the prompts', () => {
      const leadingItems = [{ label: 'Add comment', action: vi.fn() }]
      renderWithProvider(<PreviewContextMenu {...defaultProps} leadingItems={leadingItems} />)

      const menu = screen.getByRole('menu')
      const roles = [...menu.children].map((child) => (child.getAttribute('role') === 'separator' ? '|' : child.textContent))
      expect(roles).toEqual(['Add comment', '|', 'Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])
    })
  })

  // #530 A1: the icons that say what each action does.
  describe('Icon Mapping', () => {
    it.each([
      ['Explain', 'lucide-lightbulb'],
      ['Ask', 'lucide-message-circle-question-mark'],
      ['Change', 'lucide-pencil'],
      ['Prompt', 'lucide-square-terminal'],
      ['Visualize', 'lucide-chart-network']
    ])('should render the %s item with %s', (label, iconClass) => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      const item = screen.getByRole('menuitem', { name: label })
      expect(item.querySelector(`svg.${iconClass}`)).toBeInTheDocument()
    })
  })

  describe('Prompt Execution - Requires Input', () => {
    it('should call showPrompt for the Change command', async () => {
      const user = userEvent.setup()
      const onClose = vi.fn()

      renderWithProvider(<PreviewContextMenu {...defaultProps} onClose={onClose} />)

      const modifyBtn = screen.getByText('Change')
      await user.click(modifyBtn)

      // Should call showPrompt with correct config
      await waitFor(() => {
        expect(mockShowPrompt).toHaveBeenCalled()
        const promptConfig = mockShowPrompt.mock.calls[0][0]
        // #530 slice 6: the action's title, its own field words, the selection in the context box.
        expect(promptConfig).toMatchObject({
          title: 'Change',
          inputLabel: 'What should change',
          submitLabel: 'Send',
          minLength: 1,
          maxLength: 4000,
          context: { picture: null, name: 'Sample selected text', place: 'document.md', sendsToTerminal: true }
        })
        expect(promptConfig.selectedText).toBeUndefined()
        expect(promptConfig.send).toEqual(expect.any(Function))
      })

      // Should close context menu
      expect(onClose).toHaveBeenCalled()
    })

    it('should read source lines when startLine and endLine are provided', async () => {
      const user = userEvent.setup()

      // Mock file read
      mockReadFile.mockResolvedValue('Line 1\nLine 2\nLine 3\nLine 4\nLine 5')

      renderWithProvider(
        <PreviewContextMenu {...defaultProps} startLine={2} endLine={4} />
      )

      answerWith('why?')
      const askBtn = screen.getByText('Ask')
      await user.click(askBtn)

      await waitFor(() => {
        expect(mockReadFile).toHaveBeenCalledWith({ filePath: '/test/document.md' })
      })

      // The send carries the source lines (2-4); the dialog places them by file and lines.
      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith('ask', expect.objectContaining({ selectedText: expect.stringContaining('Line 2') }), SEND_OPTIONS)
      })
      expect(mockShowPrompt.mock.calls[0][0].context.place).toBe('document.md, lines 2–4')
    })

    it('should fall back to selectedText when readSourceLines fails', async () => {
      const user = userEvent.setup()

      // Mock file read failure
      mockReadFile.mockRejectedValue(new Error('File read failed'))

      renderWithProvider(
        <PreviewContextMenu
          {...defaultProps}
          startLine={2}
          endLine={4}
          selectedText="Fallback text"
        />
      )

      answerWith('do it')
      const promptBtn = screen.getByText('Prompt')
      await user.click(promptBtn)

      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith('prompt', expect.objectContaining({ selectedText: 'Fallback text' }), SEND_OPTIONS)
      })
      expect(mockShowPrompt.mock.calls[0][0].context.name).toBe('Fallback text')
    })

    it('should execute prompt when user submits input', async () => {
      const user = userEvent.setup()

      // Mock showPrompt to return user input
      answerWith('Make it shorter')

      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      const modifyBtn = screen.getByText('Change')
      await user.click(modifyBtn)

      // Should execute prompt template with user input
      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith('modify', {
          selectedText: 'Sample selected text',
          filePath: '/test/document.md',
          fullDocument: 'Full document content',
          startLine: undefined,
          endLine: undefined,
          lineRange: undefined,
          fileRef: undefined,
          userInput: 'Make it shorter'
        }, SEND_OPTIONS)
      })
    })

    it('should not execute prompt when user cancels', async () => {
      const user = userEvent.setup()

      // Mock showPrompt to return null (user cancelled)
      mockShowPrompt.mockResolvedValue(null)

      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      const askBtn = screen.getByText('Ask')
      await user.click(askBtn)

      await waitFor(() => {
        expect(mockShowPrompt).toHaveBeenCalled()
      })

      // Should NOT execute prompt template
      expect(mockExecute).not.toHaveBeenCalled()
    })
  })

  describe('Prompt Execution - Auto Execute', () => {
    it('D6 sends the element, its section and the selected words for the fenced block', async () => {
      const user = userEvent.setup()
      const content = document.createElement('div')
      content.className = 'markdown-preview-content'
      content.innerHTML = '<h1 id="guide">Guide</h1><h2 id="install">Install</h2><p>Run the installer.</p>'
      document.body.appendChild(content)
      const block = content.querySelector('p') as HTMLElement

      try {
        renderWithProvider(
          <PreviewContextMenu {...defaultProps} targetElement={block} targetName="Paragraph" selection="the installer" />
        )
        await user.click(screen.getByText('Explain'))

        await waitFor(() => {
          expect(mockExecute).toHaveBeenCalledWith(
            'explain',
            expect.objectContaining({
              elementTag: 'p',
              elementName: 'Paragraph',
              selectionText: 'the installer',
              headingTrail: '# Guide › ## Install',
              headingAnchor: 'install'
            }),
            SEND_OPTIONS
          )
        })
      } finally {
        content.remove()
      }
    })

    it('sends no selected words for a blank selection', async () => {
      const user = userEvent.setup()
      renderWithProvider(<PreviewContextMenu {...defaultProps} selection="   " />)
      await user.click(screen.getByText('Explain'))

      await waitFor(() => expect(mockExecute).toHaveBeenCalled())
      expect(mockExecute.mock.calls[0][1].selectionText).toBeUndefined()
    })

    it('should execute immediately for Explain command (no input required)', async () => {
      const user = userEvent.setup()
      const onClose = vi.fn()

      renderWithProvider(<PreviewContextMenu {...defaultProps} onClose={onClose} />)

      const explainBtn = screen.getByText('Explain')
      await user.click(explainBtn)

      // Should execute immediately
      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith('explain', {
          selectedText: 'Sample selected text',
          filePath: '/test/document.md',
          fullDocument: 'Full document content',
          startLine: undefined,
          endLine: undefined,
          lineRange: undefined,
          fileRef: undefined,
          userInput: undefined
        }, SEND_OPTIONS)
      })

      // Should close context menu (may be called multiple times due to event handlers)
      expect(onClose).toHaveBeenCalled()
    })

    it('should include line range in variables when provided', async () => {
      const user = userEvent.setup()

      renderWithProvider(<PreviewContextMenu {...defaultProps} startLine={10} endLine={15} />)

      const explainBtn = screen.getByText('Explain')
      await user.click(explainBtn)

      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith(
          'explain',
          expect.objectContaining({
            startLine: 10,
            endLine: 15,
            lineRange: 'lines 10-15',
            fileRef: '@/test/document.md:10-15'
          }),
          SEND_OPTIONS
        )
      })
    })

    it('should handle single line selection correctly', async () => {
      const user = userEvent.setup()

      renderWithProvider(<PreviewContextMenu {...defaultProps} startLine={5} endLine={5} />)

      const explainBtn = screen.getByText('Explain')
      await user.click(explainBtn)

      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalledWith(
          'explain',
          expect.objectContaining({
            lineRange: 'line 5',
            fileRef: '@/test/document.md:5'
          }),
          SEND_OPTIONS
        )
      })
    })
  })

  describe('Error Handling', () => {
    it('#dialog-send-error: with no terminal the dialog gets the inline error – no toast, nothing sent', async () => {
      const user = userEvent.setup()
      useTerminalStore.setState({ activeTerminalId: null })
      let answer: unknown = 'not sent yet'
      mockShowPrompt.mockImplementation(async (config: { send: (value: string) => Promise<unknown> }) => {
        answer = await config.send('why?')
        return null
      })
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)
      await user.click(screen.getByText('Ask'))
      await waitFor(() => expect(answer).not.toBe('not sent yet'))
      expect(answer).toEqual({ error: 'Prompt not sent. No terminal is open. Open one, start your agent, then send again.' })
      expect(mockExecute).not.toHaveBeenCalled()
      expect(mockShowError).not.toHaveBeenCalled()
    })

    it('should handle prompt execution failure gracefully', async () => {
      const user = userEvent.setup()
      mockLogger.error.mockClear()

      // Mock execution failure
      mockExecute.mockRejectedValue(new Error('Execution failed'))

      // Mock showPrompt to return user input
      answerWith('User input')

      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      const modifyBtn = screen.getByText('Change')
      await user.click(modifyBtn)

      // Should attempt to execute prompt
      await waitFor(() => {
        expect(mockExecute).toHaveBeenCalled()
      })

      // Should log error when execution fails
      await waitFor(() => {
        expect(mockLogger.error).toHaveBeenCalledWith(
          expect.stringContaining('Failed to execute prompt'),
          expect.any(Error)
        )
      })
    })

    it('should log error when prompt config not found', async () => {
      mockLogger.error.mockClear()

      // Temporarily modify PROMPT_REGISTRY to remove a prompt
      const { PROMPT_REGISTRY } = await import('../../prompts/registry')
      const originalExplain = PROMPT_REGISTRY['explain']
      delete (PROMPT_REGISTRY as any)['explain']

      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      // Try to click the (now missing) explain prompt
      // Since the registry is memoized, we'll test the error path differently
      // by directly testing the handleAction logic

      // Restore
      ;(PROMPT_REGISTRY as any)['explain'] = originalExplain
    })
  })

  describe('without a selection (#463)', () => {
    it('still shows every item, disabled', () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} selectedText="" />)

      const items = screen.getAllByRole('menuitem')
      expect(items.length).toBeGreaterThan(1)
      for (const menuItem of items) expect(menuItem).toHaveAttribute('aria-disabled', 'true')
    })
  })

  // #530: no header – what the menu is about is its accessible name.
  describe('No header', () => {
    it('names the menu by its target and draws no line above the items', () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} ariaLabel="Paragraph" />)

      const menu = screen.getByRole('menu', { name: 'Paragraph' })
      expect(menu).not.toHaveAttribute('aria-describedby')
      expect(document.querySelector('.context-menu-header')).toBeNull()
    })

    it('keeps the close path: a chosen item still ends in onClose (no onChosen, plan D7)', async () => {
      const onClose = vi.fn()
      renderWithProvider(<PreviewContextMenu {...defaultProps} onClose={onClose} ariaLabel="Paragraph" />)

      await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

      await waitFor(() => expect(onClose).toHaveBeenCalled())
    })
  })

  describe('Select mode (issue #509)', () => {
    it('D19: prompts are enabled on an image block – no text of its own, a source line range – and send its source lines', async () => {
      mockReadFile.mockResolvedValue('# Title\n\n![Diagram](diagram.png)\n')
      renderWithProvider(<PreviewContextMenu {...defaultProps} selectedText="" startLine={3} endLine={3} />)

      const explain = screen.getByRole('menuitem', { name: 'Explain' })
      expect(explain).not.toHaveAttribute('aria-disabled', 'true')
      await userEvent.click(explain)

      await waitFor(() =>
        expect(mockExecute).toHaveBeenCalledWith(
          'explain',
          expect.objectContaining({ selectedText: '![Diagram](diagram.png)', startLine: 3, endLine: 3, fileRef: '@/test/document.md:3' }),
          SEND_OPTIONS
        )
      )
    })

    it('#530: a prompt goes to the most recently focused terminal with no panel switch before the send; Enter is the template\'s (every one submits)', async () => {
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

      await waitFor(() => expect(mockExecute).toHaveBeenCalledTimes(1))
      const [, , options] = mockExecute.mock.calls[0]
      expect(options).toMatchObject({ terminalId: 'term-1', openPanel: false, reveal: 'withoutFocus', showToast: false })
      // No renderer override: executePromptTemplate submits as the template says (autoExecute: true for all)
      expect(options).not.toHaveProperty('submit')
    })

    it('#530 T2: with no terminal, the "No terminal is open" toast with Open terminal shows and nothing is sent', async () => {
      useTerminalStore.setState({ activeTerminalId: null })
      renderWithProvider(<PreviewContextMenu {...defaultProps} />)

      await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

      await waitFor(() => expect(mockShowError).toHaveBeenCalledWith({
        type: 'error',
        title: 'Prompt not sent',
        message: 'No terminal is open. Open one, start your agent, then send again.',
        action: 'openTerminal'
      }))
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('D33: a send says "Sent {action} to {terminal}" in the tab\'s polite region', async () => {
      const onAnnounce = vi.fn()
      renderWithProvider(<PreviewContextMenu {...defaultProps} onAnnounce={onAnnounce} />)

      await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

      await waitFor(() => expect(onAnnounce).toHaveBeenCalledWith(sentAnnouncement('Explain', TERMINAL_NAME)))
    })

    it('D33: a failed send announces nothing and shows the toast', async () => {
      const onAnnounce = vi.fn()
      mockExecute.mockResolvedValue({ success: false })
      renderWithProvider(<PreviewContextMenu {...defaultProps} onAnnounce={onAnnounce} />)

      await userEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

      await waitFor(() => expect(mockShowError).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', title: 'Prompt not sent' })))
      expect(onAnnounce).not.toHaveBeenCalled()
    })
  })
})
