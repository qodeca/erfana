// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyAppSelection, terminalMenuActions } from './terminalMenuActions'

const { readText, writeText, openWebLinkIn, warn, reveal } = vi.hoisted(() => ({
  readText: vi.fn(),
  writeText: vi.fn(async () => true),
  openWebLinkIn: vi.fn(async () => undefined),
  warn: vi.fn(),
  reveal: vi.fn(async () => undefined)
}))
vi.mock('../../../services/textClipboard', () => ({ textClipboard: { readText, writeText } }))
vi.mock('./terminalLinks', () => ({ openWebLinkIn, warnTerminalLinkNotOpened: warn }))
vi.mock('../../../utils/terminalFileAccess', () => ({ revealTerminalFile: reveal }))

describe('copyAppSelection', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps the program\'s own copy of the same text, and replaces any other', async () => {
    readText.mockResolvedValueOnce('hello world')
    await copyAppSelection('hello\n  world')
    expect(writeText).not.toHaveBeenCalled()
    readText.mockResolvedValueOnce('older text')
    await copyAppSelection('hello')
    expect(writeText).toHaveBeenCalledWith('hello')
  })
})

describe('terminalMenuActions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hands a web link and a file to their openers', () => {
    const link = { kind: 'web', url: 'https://a.test/', hyperlink: false } as const
    terminalMenuActions.openWebLink(link, 'system')
    terminalMenuActions.revealFile('/t/a.md')
    expect(openWebLinkIn).toHaveBeenCalledWith(link, 'system')
    expect(reveal).toHaveBeenCalledWith('/t/a.md')
  })

  it('reports a link that did not open instead of throwing', async () => {
    const error = new Error('refused')
    openWebLinkIn.mockRejectedValueOnce(error)
    terminalMenuActions.openWebLink({ kind: 'web', url: 'https://a.test/', hyperlink: false }, 'tab')
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(error))
  })
})
