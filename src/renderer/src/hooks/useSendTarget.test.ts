// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Where the dialog's Send goes (#530 slice 6, T17): the context box's target line. */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const status = vi.hoisted(() => ({ terminalTargetStatus: vi.fn() }))
vi.mock('../services/terminal/terminalTargetStatus', () => status)

import { useTerminalStore } from '../stores/useTerminalStore'
import { sendTargetLine, useSendTarget } from './useSendTarget'

afterEach(() => {
  useTerminalStore.setState({ activeTerminalId: null })
  status.terminalTargetStatus.mockReset()
})

describe('sendTargetLine', () => {
  it('names the terminal and its program, "…" while unknown, and warns for a bare shell, a wrapper or no terminal', () => {
    expect(sendTargetLine('Terminal', { kind: 'agent', process: 'claude' })).toEqual({ text: 'Sends to Terminal · claude', warn: false })
    // A wrapper still gets the prompt (SEC-2), but the line says Erfana cannot see inside it (#530 QG-7 S1)
    expect(sendTargetLine('Terminal', { kind: 'wrapper', process: 'tmux' })).toEqual({
      text: "Sends to Terminal · tmux – Erfana can't see what runs inside it. Check your agent is in front before you send.",
      warn: true
    })
    expect(sendTargetLine('Terminal', { kind: 'unknown', process: 'zsh' })).toEqual({ text: 'Sends to Terminal · …', warn: false })
    expect(sendTargetLine('Terminal', null)).toEqual({ text: 'Sends to Terminal · …', warn: false })
    expect(sendTargetLine('Terminal', { kind: 'shell', process: 'zsh' })).toEqual({
      text: 'Terminal is running zsh, not an agent. Start your agent there before you send.',
      warn: true
    })
    expect(sendTargetLine(null, null)).toEqual({ text: 'No terminal open. Open one and start your agent there before you send.', warn: true })
  })
})

describe('useSendTarget', () => {
  it('is nothing when the dialog sends nowhere, and asks nothing', () => {
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    const { result } = renderHook(() => useSendTarget(false))
    expect(result.current).toBeNull()
    expect(status.terminalTargetStatus).not.toHaveBeenCalled()
  })

  it('without a terminal warns at once, asking nothing', () => {
    const { result } = renderHook(() => useSendTarget(true))
    expect(result.current).toMatchObject({ warn: true })
    expect(status.terminalTargetStatus).not.toHaveBeenCalled()
  })

  it('asks main about the most recently focused terminal and shows its answer, not a stale one after a switch', async () => {
    status.terminalTargetStatus.mockResolvedValueOnce({ kind: 'agent', process: 'claude', fresh: true })
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    const { result } = renderHook(() => useSendTarget(true))
    expect(result.current).toEqual({ text: 'Sends to Terminal · …', warn: false })
    await act(async () => undefined)
    expect(status.terminalTargetStatus).toHaveBeenCalledWith('term-1')
    expect(result.current).toEqual({ text: 'Sends to Terminal · claude', warn: false })

    let answer: (value: unknown) => void = () => undefined
    status.terminalTargetStatus.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
    act(() => useTerminalStore.setState({ activeTerminalId: 'term-2' }))
    // term-1's answer is not term-2's.
    expect(result.current).toEqual({ text: 'Sends to Terminal · …', warn: false })
    await act(async () => answer({ kind: 'shell', process: 'zsh', fresh: true }))
    expect(result.current).toMatchObject({ warn: true })
  })

  it('ignores an answer that lands after the dialog closed', async () => {
    let answer: (value: unknown) => void = () => undefined
    status.terminalTargetStatus.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    const { unmount } = renderHook(() => useSendTarget(true))
    unmount()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await act(async () => answer({ kind: 'agent', process: 'claude', fresh: true }))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})
