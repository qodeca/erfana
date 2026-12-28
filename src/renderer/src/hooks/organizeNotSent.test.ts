// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** An import that worked never ends with an error about a prompt nobody asked for (DT-027). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { showGlobalToast } = vi.hoisted(() => ({ showGlobalToast: vi.fn() }))
vi.mock('../components/Toast/toastService', () => ({ showGlobalToast }))
const { showSendProblem } = vi.hoisted(() => ({ showSendProblem: vi.fn() }))
vi.mock('../services/prompts/sendToast', () => ({ showSendProblem }))

import { reportOrganizeNotSent } from './organizeNotSent'

describe('reportOrganizeNotSent', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['refusedShell', 'noTerminal'] as const)('says that no agent is running for %s', (outcome) => {
    reportOrganizeNotSent(outcome)
    expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'info', message: expect.stringMatching(/^The import is done\. No agent is running/) })
    )
  })

  it('says only that it could not ask when the send never reached main', () => {
    reportOrganizeNotSent(undefined)
    expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'info', message: expect.stringMatching(/^The import is done, but the agent could not be asked/) })
    )
  })

  it('leaves on its own', () => {
    reportOrganizeNotSent('noTerminal')
    expect(showGlobalToast.mock.calls[0][0].duration).toBeGreaterThan(0)
  })

  it('gives the usual warning when the text waits in the terminal for Enter', () => {
    reportOrganizeNotSent('pastedEnterFailed')
    expect(showSendProblem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Prompt pasted, not sent' }))
    expect(showGlobalToast).not.toHaveBeenCalled()
  })
})
