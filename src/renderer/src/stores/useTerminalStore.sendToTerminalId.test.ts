// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `sendToTerminalId` (#530 slice 4): a prompt goes to main's
 * `terminal:sendPrompt`, which guards, strips, pastes once and presses Enter
 * itself. The paste-and-settle behaviour it replaced is pinned main-side in
 * `src/main/services/terminal/promptSend.test.ts` and
 * `src/shared/terminal/inputSettle.test.ts`.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createTerminalStore } from './useTerminalStore'
import type { ITerminalOperations } from '../interfaces/ITerminalOperations'

const mockWrite = vi.fn()
const mockSendPrompt = vi.fn<ITerminalOperations['sendPrompt']>()
const mockTerminalOps: ITerminalOperations = { write: mockWrite, sendPrompt: mockSendPrompt }
const useTerminalStore = createTerminalStore(mockTerminalOps)

describe('useTerminalStore.sendToTerminalId', () => {
  beforeEach(() => {
    useTerminalStore.setState({ activeTerminalId: 'active-term', activityById: new Map(), userInputById: new Map() })
    vi.clearAllMocks()
    mockSendPrompt.mockResolvedValue({ outcome: 'sent', process: 'claude' })
  })

  it('asks main to send to the named terminal, not the active one, with Enter by default', async () => {
    expect(await useTerminalStore.getState().sendToTerminalId('target-term', 'explain this')).toEqual({ outcome: 'sent', process: 'claude' })
    expect(mockSendPrompt).toHaveBeenCalledExactlyOnceWith({ terminalId: 'target-term', text: 'explain this', submit: true })
  })

  it('never writes the paste or Enter itself: the one write is main\'s (QG A8)', async () => {
    await useTerminalStore.getState().sendToTerminalId('t1', 'line one\nline two')
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('passes submit: false through, for a paste without Enter', async () => {
    await useTerminalStore.getState().sendToTerminalId('t1', 'draft', { submit: false })
    expect(mockSendPrompt).toHaveBeenCalledWith({ terminalId: 't1', text: 'draft', submit: false })
  })

  it('passes the text as given: control characters are stripped by main, which owns the paste', async () => {
    const text = 'a\x1b[201~b'
    await useTerminalStore.getState().sendToTerminalId('t1', text)
    expect(mockSendPrompt.mock.calls[0][0].text).toBe(text)
  })

  it.each([
    ['refusedShell', 'zsh'],
    ['noTerminal', null],
    ['failed', null]
  ] as const)('answers main\'s %s as is and marks no input', async (outcome, process) => {
    mockSendPrompt.mockResolvedValue({ outcome, process })
    expect(await useTerminalStore.getState().sendToTerminalId('t1', 'hi')).toEqual({ outcome, process })
    expect(useTerminalStore.getState().userInputById.has('t1')).toBe(false)
  })

  it.each(['sent', 'pastedEnterFailed'] as const)('marks user input and activity on the named terminal when the text reached it (%s)', async outcome => {
    mockSendPrompt.mockResolvedValue({ outcome, process: 'node' })
    await useTerminalStore.getState().sendToTerminalId('t1', 'hi')
    expect(useTerminalStore.getState().userInputById.has('t1')).toBe(true)
    expect(useTerminalStore.getState().activityById.has('t1')).toBe(true)
  })

  it('answers noTerminal for an empty terminal id without asking main', async () => {
    expect(await useTerminalStore.getState().sendToTerminalId('', 'hi')).toEqual({ outcome: 'noTerminal', process: null })
    expect(mockSendPrompt).not.toHaveBeenCalled()
  })

  it('answers failed without asking main when only control characters and spaces are left', async () => {
    expect(await useTerminalStore.getState().sendToTerminalId('t1', ' \x1b\x07 \n')).toEqual({ outcome: 'failed', process: null })
    expect(mockSendPrompt).not.toHaveBeenCalled()
  })

  it('answers failed when the IPC call rejects', async () => {
    mockSendPrompt.mockRejectedValue(new Error('gone'))
    expect(await useTerminalStore.getState().sendToTerminalId('t1', 'hi')).toEqual({ outcome: 'failed', process: null })
    expect(useTerminalStore.getState().userInputById.has('t1')).toBe(false)
  })
})
