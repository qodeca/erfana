// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyAppSelection, terminalMenuActions } from './terminalMenuActions'

const { readText, writeText, openWebLinkIn, warn, reveal, errorToast, infoToast, logWarn } = vi.hoisted(() => ({
  errorToast: vi.fn(),
  infoToast: vi.fn(),
  logWarn: vi.fn(),
  readText: vi.fn(),
  writeText: vi.fn(async () => true),
  openWebLinkIn: vi.fn(async () => undefined),
  warn: vi.fn(),
  reveal: vi.fn(async () => undefined)
}))
vi.mock('../../../services/textClipboard', () => ({ textClipboard: { readText, writeText } }))
vi.mock('./terminalLinks', () => ({ openWebLinkIn, warnTerminalLinkNotOpened: warn }))
vi.mock('../../../utils/toastHelpers', () => ({ showErrorToast: errorToast, showInfoToast: infoToast }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: logWarn } }))
vi.mock('../../../utils/terminalFileAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/terminalFileAccess')>()),
  revealTerminalFile: reveal
}))

describe('copyAppSelection', () => {
  beforeEach(() => vi.clearAllMocks())

  const copy = (text: string, visibleOnly = false): Promise<void> => copyAppSelection({ text, visibleOnly })

  // A program that copies its own selection knows the text it drew: its copy has no
  // margins, and none of the breaks it added to fit the screen. So the two texts are
  // the same when they differ only where the screen has a line break: the break and
  // the spaces around it may be another break, a space, or nothing (a word cut in two).
  it.each([
    ['a line wrapped at a space', 'hello\n  world', 'hello world'],
    ['a word cut in two', '  /some/long-\n  path.md  ', '/some/long-path.md'],
    ['a real line break', 'one\n\n  two', 'one\n\ntwo\n']
  ])("keeps the program's own copy: %s", async (_name, screen, copied) => {
    readText.mockResolvedValueOnce(copied)
    await copy(screen)
    expect(writeText).not.toHaveBeenCalled()
  })

  // Any other space is part of the text
  it.each([
    ['other text', 'hello', 'older text'],
    ['the same letters without the space', 'echo hello', 'echohello'],
    ['the same letters with a space more', 'echohello', 'echo hello'],
    ['the first row only', 'one\ntwo', 'one'],
    ['more than the selection', 'one', 'one two']
  ])('replaces %s in the clipboard', async (_name, screen, copied) => {
    readText.mockResolvedValueOnce(copied)
    await copy(screen)
    expect(writeText).toHaveBeenCalledWith(screen)
    expect(infoToast).not.toHaveBeenCalled()
  })

  it('says when only the visible part was there to copy, and only when it was copied', async () => {
    readText.mockResolvedValue('')
    writeText.mockResolvedValueOnce(false)
    await copy('line 5', true)
    expect(infoToast).not.toHaveBeenCalled()
    await copy('line 5', true)
    expect(infoToast.mock.calls).toEqual([['Text copied', 'Only the visible part was copied.']])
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

  it('says that a reveal failed, and logs no path', async () => {
    reveal.mockRejectedValueOnce(new Error('cannot show /home/someone/a.md'))
    terminalMenuActions.revealFile('/home/someone/a.md')
    await vi.waitFor(() => expect(errorToast).toHaveBeenCalledWith('File not shown', expect.any(String)))
    expect(JSON.stringify([logWarn.mock.calls, errorToast.mock.calls])).not.toContain('someone')
  })
})
