// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => ({ showGlobalToast: vi.fn(), dismissGlobalToasts: vi.fn() }))
const activity = vi.hoisted(() => ({ setActivePanel: vi.fn() }))
vi.mock('../../components/Toast/toastService', () => toast)
vi.mock('../../stores/useActivityBarStore', () => ({ useActivityBarStore: { getState: () => activity } }))

import { OPEN_TERMINAL_LABEL, showSendProblem } from './sendToast'
import { sendProblem } from './sendWords'

describe('showSendProblem', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows nothing for a sent prompt, and takes away the message of an earlier problem', () => {
    showSendProblem(sendProblem('noTerminal'))
    const { topic } = toast.showGlobalToast.mock.calls[0][0] as { topic?: string }
    expect(topic).toEqual(expect.any(String))
    expect(toast.dismissGlobalToasts).not.toHaveBeenCalled()

    showSendProblem(null)
    expect(toast.showGlobalToast).toHaveBeenCalledOnce()
    expect(toast.dismissGlobalToasts).toHaveBeenCalledExactlyOnceWith(topic)
  })

  it('T1 is an error toast without a button', () => {
    showSendProblem(sendProblem('refusedShell'))
    expect(toast.showGlobalToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', title: 'Prompt not sent' }))
    expect(toast.showGlobalToast.mock.calls[0][0]).not.toHaveProperty('action')
  })

  it('T2 carries Open terminal, which shows the terminal panel', () => {
    showSendProblem(sendProblem('noTerminal'))
    const payload = toast.showGlobalToast.mock.calls[0][0] as { action: { label: string; onClick: () => void } }
    expect(payload.action.label).toBe(OPEN_TERMINAL_LABEL)
    payload.action.onClick()
    expect(activity.setActivePanel).toHaveBeenCalledWith('terminal', 'right')
  })

  it('"Prompt pasted, not sent" is a warning toast', () => {
    showSendProblem(sendProblem('pastedEnterFailed'))
    expect(toast.showGlobalToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Prompt pasted, not sent' }))
  })
})
