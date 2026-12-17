// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Paste delivery (#449) moved to main with #530 slice 4: main pastes once and
 * waits for the echo to settle before Enter (`src/main/services/terminal/promptSend.test.ts`,
 * `src/shared/terminal/inputSettle.test.ts`). What stays here is the
 * renderer's half: a large prompt goes to main whole, in one call, and the
 * renderer never writes a piece of it or an Enter.
 */
import { describe, it, expect, vi } from 'vitest'
import { createTerminalStore } from './useTerminalStore'
import type { ITerminalOperations } from '../interfaces/ITerminalOperations'

describe('useTerminalStore.sendToTerminal autoExecute – paste delivery (#449, #530)', () => {
  it('hands a paste larger than 10 KB to main whole, in one call, and writes nothing itself', async () => {
    const write = vi.fn<ITerminalOperations['write']>()
    const sendPrompt = vi.fn<ITerminalOperations['sendPrompt']>(async () => ({ outcome: 'sent', process: 'claude' }))
    const store = createTerminalStore({ write, sendPrompt })
    store.setState({ activeTerminalId: 'term1' })
    const text = 'x'.repeat(12 * 1024) + '\nlast line'
    expect(await store.getState().sendToTerminal(text, true)).toBe(true)
    expect(sendPrompt).toHaveBeenCalledExactlyOnceWith({ terminalId: 'term1', text, submit: true })
    expect(write).not.toHaveBeenCalled()
  })
})
