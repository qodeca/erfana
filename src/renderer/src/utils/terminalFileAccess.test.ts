// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mayOpenTerminalFile, revealTerminalFile } from './terminalFileAccess'

const { useFromTerminal, toast } = vi.hoisted(() => ({ useFromTerminal: vi.fn(), toast: vi.fn() }))
vi.mock('../services/fileGateway', () => ({ fileGateway: { useFromTerminal } }))
vi.mock('./toastHelpers', () => ({ showWarningToast: toast }))

describe('terminal file access', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['done', true, 0],
    ['cancelled', false, 0],
    ['missing', false, 1],
    ['refused', false, 1]
  ])('main answers %s: may open %s, %i messages', async (status, allowed, messages) => {
    useFromTerminal.mockResolvedValue({ status })
    await expect(mayOpenTerminalFile('/t/a.md')).resolves.toBe(allowed)
    expect(useFromTerminal).toHaveBeenCalledWith({ filePath: '/t/a.md', action: 'open' })
    expect(toast).toHaveBeenCalledTimes(messages)
  })

  it('reveals without asking to open', async () => {
    useFromTerminal.mockResolvedValue({ status: 'done' })
    await revealTerminalFile('/t/a.md')
    expect(useFromTerminal).toHaveBeenCalledWith({ filePath: '/t/a.md', action: 'reveal' })
  })
})
