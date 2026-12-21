// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Where the dialog's Send goes (#530 slice 6, T17): the context box's target line. */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const status = vi.hoisted(() => ({ terminalTargetStatus: vi.fn() }))
vi.mock('../services/terminal/terminalTargetStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/terminal/terminalTargetStatus')>()),
  ...status
}))

import { useTerminalStore } from '../stores/useTerminalStore'
import { TARGET_REASK_LIMIT, TARGET_REASK_MS } from '../services/terminal/terminalTargetStatus'
import { sendTargetLine, useSendTarget } from './useSendTarget'

afterEach(() => {
  vi.useRealTimers()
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

describe('useSendTarget on a first read with no process snapshot yet (Windows)', () => {
  const STALE = { kind: 'unknown', process: null, fresh: false } as const
  const SHELL = { kind: 'shell', process: 'pwsh', fresh: true } as const

  it('asks again while the answer is not fresh, so the bare-shell warning shows', async () => {
    vi.useFakeTimers()
    status.terminalTargetStatus.mockResolvedValueOnce(STALE).mockResolvedValueOnce(STALE).mockResolvedValue(SHELL)
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    const { result } = renderHook(() => useSendTarget(true))
    await act(async () => undefined)
    expect(result.current).toEqual({ text: 'Sends to Terminal · …', warn: false })

    await act(async () => vi.advanceTimersByTime(TARGET_REASK_MS))
    await act(async () => vi.advanceTimersByTime(TARGET_REASK_MS))
    expect(status.terminalTargetStatus).toHaveBeenCalledTimes(3)
    expect(result.current).toEqual({ text: 'Terminal is running pwsh, not an agent. Start your agent there before you send.', warn: true })

    // A fresh answer stands: no more asks.
    await act(async () => vi.advanceTimersByTime(TARGET_REASK_MS * 3))
    expect(status.terminalTargetStatus).toHaveBeenCalledTimes(3)
  })

  it('stops after the re-ask limit when the answer never turns fresh', async () => {
    vi.useFakeTimers()
    status.terminalTargetStatus.mockResolvedValue(STALE)
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    renderHook(() => useSendTarget(true))
    await act(async () => undefined)
    for (let i = 0; i < TARGET_REASK_LIMIT + 2; i++) {
      await act(async () => vi.advanceTimersByTime(TARGET_REASK_MS))
    }
    expect(status.terminalTargetStatus).toHaveBeenCalledTimes(TARGET_REASK_LIMIT + 1)
  })

  it('asks nothing more once the dialog closes', async () => {
    vi.useFakeTimers()
    status.terminalTargetStatus.mockResolvedValue(STALE)
    useTerminalStore.setState({ activeTerminalId: 'term-1' })
    const { unmount } = renderHook(() => useSendTarget(true))
    await act(async () => undefined)
    expect(status.terminalTargetStatus).toHaveBeenCalledTimes(1)
    unmount()
    await act(async () => vi.advanceTimersByTime(TARGET_REASK_MS * 3))
    expect(status.terminalTargetStatus).toHaveBeenCalledTimes(1)
  })
})
