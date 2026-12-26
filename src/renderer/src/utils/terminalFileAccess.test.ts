// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mayOpenTerminalFile, revealTerminalFile } from './terminalFileAccess'

const { useFromTerminal, toast, info } = vi.hoisted(() => ({ useFromTerminal: vi.fn(), toast: vi.fn(), info: vi.fn() }))
vi.mock('../services/fileGateway', () => ({ fileGateway: { useFromTerminal } }))
vi.mock('./toastHelpers', () => ({ showWarningToast: toast, showInfoToast: info }))

describe('terminal file access', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['done', true],
    ['cancelled', false]
  ])('main answers %s: may open %s, no message', async (status, allowed) => {
    useFromTerminal.mockResolvedValue({ status })
    await expect(mayOpenTerminalFile('/t/a.md')).resolves.toBe(allowed)
    expect(useFromTerminal).toHaveBeenCalledWith({ filePath: '/t/a.md', action: 'open' })
    expect(toast).not.toHaveBeenCalled()
  })

  it.each([
    ['missing', 'File not found', /no longer exists/],
    ['folder', 'Folder not opened', /opens files only/],
    ['denied', 'File not opened', /permission/],
    ['system', 'File not opened', /system folders/],
    ['refused', 'File not opened', /cannot use this path/]
  ])('main answers %s: not opened, and says why once', async (status, title, message) => {
    useFromTerminal.mockResolvedValue({ status })
    await expect(mayOpenTerminalFile('/t/a.md')).resolves.toBe(false)
    expect(toast.mock.calls).toEqual([[title, expect.stringMatching(message)]])
  })

  it('a link that leads outside the project: opens, and says where the changes go', async () => {
    useFromTerminal.mockResolvedValue({ status: 'done', linkTo: '/h/.zshrc' })
    await expect(mayOpenTerminalFile('/p/notes.md')).resolves.toBe(true)
    expect(info.mock.calls).toEqual([['This name is a link', 'Your changes are saved to /h/.zshrc']])
    expect(toast).not.toHaveBeenCalled()
  })

  it('reveals without asking to open', async () => {
    useFromTerminal.mockResolvedValue({ status: 'done' })
    await revealTerminalFile('/t/a.md')
    expect(useFromTerminal).toHaveBeenCalledWith({ filePath: '/t/a.md', action: 'reveal' })
  })

  it.each(['denied', 'system', 'refused'])('a reveal main answers %s says it was not shown, never "not opened"', async (status) => {
    useFromTerminal.mockResolvedValue({ status })
    await revealTerminalFile('/t/a.md')
    expect(toast.mock.calls).toEqual([['File not shown', expect.not.stringMatching(/open/)]])
  })
})
