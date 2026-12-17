// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `sendToTerminal(text, autoExecute)` on the active terminal.
 *
 * - autoExecute: a prompt – `sendToTerminalId`, i.e. main's
 *   `terminal:sendPrompt` (#530 slice 4); true only when it was sent. The
 *   Enter timing (#449) lives main-side now (`promptSend.test.ts`).
 * - no autoExecute: a plain write, never Enter – multi-line text as one
 *   bracketed paste, single-line text as is.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createTerminalStore } from './useTerminalStore'
import type { ITerminalOperations } from '../interfaces/ITerminalOperations'

const mockWrite = vi.fn()
const mockSendPrompt = vi.fn<ITerminalOperations['sendPrompt']>()
const mockTerminalOps: ITerminalOperations = { write: mockWrite, sendPrompt: mockSendPrompt }
const useTerminalStore = createTerminalStore(mockTerminalOps)

describe('useTerminalStore.sendToTerminal', () => {
  beforeEach(() => {
    useTerminalStore.setState({ activeTerminalId: null, activityById: new Map(), userInputById: new Map() })
    vi.clearAllMocks()
    mockWrite.mockResolvedValue({ success: true })
    mockSendPrompt.mockResolvedValue({ outcome: 'sent', process: 'claude' })
  })

  describe('with autoExecute (a prompt)', () => {
    it('goes to main\'s sendPrompt for the active terminal with Enter, and writes nothing itself', async () => {
      useTerminalStore.setState({ activeTerminalId: 'term1' })
      expect(await useTerminalStore.getState().sendToTerminal('echo hello', true)).toBe(true)
      expect(mockSendPrompt).toHaveBeenCalledExactlyOnceWith({ terminalId: 'term1', text: 'echo hello', submit: true })
      expect(mockWrite).not.toHaveBeenCalled()
    })

    it.each(['refusedShell', 'noTerminal', 'pastedEnterFailed', 'failed'] as const)('is false when main answers %s', async outcome => {
      useTerminalStore.setState({ activeTerminalId: 'term1' })
      mockSendPrompt.mockResolvedValue({ outcome, process: null })
      expect(await useTerminalStore.getState().sendToTerminal('hi', true)).toBe(false)
    })

    it('is false when the IPC call rejects', async () => {
      useTerminalStore.setState({ activeTerminalId: 'term1' })
      mockSendPrompt.mockRejectedValue(new Error('ipc'))
      expect(await useTerminalStore.getState().sendToTerminal('hi', true)).toBe(false)
    })

    it('is false for an empty text, without asking main', async () => {
      useTerminalStore.setState({ activeTerminalId: 'term1' })
      expect(await useTerminalStore.getState().sendToTerminal('', true)).toBe(false)
      expect(mockSendPrompt).not.toHaveBeenCalled()
    })
  })

  it('is false with no active terminal, and sends nothing', async () => {
    expect(await useTerminalStore.getState().sendToTerminal('echo hello', true)).toBe(false)
    expect(await useTerminalStore.getState().sendToTerminal('echo hello', false)).toBe(false)
    expect(mockSendPrompt).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
  })

  describe('without autoExecute (a plain write)', () => {
    beforeEach(() => useTerminalStore.setState({ activeTerminalId: 'term1' }))

    it('writes single-line text as is and never Enter', async () => {
      expect(await useTerminalStore.getState().sendToTerminal('ls -la', false)).toBe(true)
      expect(mockWrite).toHaveBeenCalledExactlyOnceWith('term1', 'ls -la')
      expect(mockSendPrompt).not.toHaveBeenCalled()
    })

    it('wraps multi-line text in one bracketed paste with \\r line endings (\\r\\n normalised)', async () => {
      await useTerminalStore.getState().sendToTerminal('a\r\nb\nc', false)
      expect(mockWrite).toHaveBeenCalledExactlyOnceWith('term1', '\x1b[200~a\rb\rc\x1b[201~')
    })

    it('is false when the write fails or throws, and marks no input', async () => {
      mockWrite.mockResolvedValueOnce({ success: false, error: 'closed' })
      expect(await useTerminalStore.getState().sendToTerminal('x', false)).toBe(false)
      mockWrite.mockRejectedValueOnce(new Error('ipc'))
      expect(await useTerminalStore.getState().sendToTerminal('x', false)).toBe(false)
      expect(useTerminalStore.getState().userInputById.has('term1')).toBe(false)
    })

    it('counts a programmatic write as user input for the restart and quit guards', async () => {
      await useTerminalStore.getState().sendToTerminal('x', false)
      expect(useTerminalStore.getState().userInputById.has('term1')).toBe(true)
    })

    it('keeps two writes to the same terminal in order', async () => {
      let release: (value: { success: boolean }) => void = () => undefined
      mockWrite.mockImplementationOnce(() => new Promise(resolve => (release = resolve)))
      const first = useTerminalStore.getState().sendToTerminal('first', false)
      const second = useTerminalStore.getState().sendToTerminal('second', false)
      await Promise.resolve()
      expect(mockWrite).toHaveBeenCalledTimes(1)
      release({ success: true })
      expect(await first).toBe(true)
      expect(await second).toBe(true)
      expect(mockWrite.mock.calls.map(call => call[1])).toEqual(['first', 'second'])
    })
  })
})
