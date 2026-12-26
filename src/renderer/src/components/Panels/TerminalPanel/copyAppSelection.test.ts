// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyAppSelection } from './copyAppSelection'

const { readText, writeText, warningToast } = vi.hoisted(() => ({
  readText: vi.fn(),
  writeText: vi.fn(async () => true),
  warningToast: vi.fn()
}))
vi.mock('../../../services/textClipboard', () => ({ textClipboard: { readText, writeText } }))
vi.mock('../../../utils/toastHelpers', () => ({ showWarningToast: warningToast }))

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
    expect(warningToast).not.toHaveBeenCalled()
  })

  describe('when the rows that scrolled away are missing', () => {
    const visible = 'line 4\n  line 5'

    it('copies the visible ones and warns, but only when they were copied', async () => {
      readText.mockResolvedValue('')
      writeText.mockResolvedValueOnce(false)
      await copy(visible, true)
      expect(warningToast).not.toHaveBeenCalled()
      await copy(visible, true)
      expect(writeText).toHaveBeenLastCalledWith(visible)
      expect(warningToast.mock.calls).toEqual([
        ['Only part of the text was copied', 'The rows that scrolled away are missing. Copy them separately.']
      ])
    })

    it.each([
      ['at its end', 'line 3\nline 4\nline 5\n'],
      ['at its start, with the wrap taken out', 'line 4 line 5\nline 6'],
      ['after a row that starts the same', 'line 4\nline 4\nline 5']
    ])("keeps the program's whole copy, which holds them %s", async (_name, copied) => {
      readText.mockResolvedValueOnce(copied)
      await copy(visible, true)
      expect(writeText).not.toHaveBeenCalled()
      expect(warningToast).not.toHaveBeenCalled()
    })

    it.each([
      ['other text', 'older text'],
      ['one of the rows only', 'line 3\nline 4'],
      ['the rows with other spaces in them', 'line 3\nline  4\nline 5'],
      ['the visible rows alone, copied before', 'line 4\nline 5'],
      ['them in the middle of other text, which no scroll in one direction gives', 'line 3\nline 4\nline 5\nline 6']
    ])('warns when the clipboard holds %s', async (_name, copied) => {
      readText.mockResolvedValueOnce(copied)
      await copy(visible, true)
      expect(writeText).toHaveBeenCalledWith(visible)
      expect(warningToast).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['one word', 'line'],
      ['one row between empty ones', '\n  line 5  \n\n']
    ])('warns when only %s is visible: older text can hold it by chance', async (_name, screen) => {
      readText.mockResolvedValueOnce('older text\nline 5')
      await copy(screen, true)
      expect(writeText).toHaveBeenCalledWith(screen)
      expect(warningToast).toHaveBeenCalledTimes(1)
    })

    it('does not take empty rows for a part of any text', async () => {
      readText.mockResolvedValueOnce('older text')
      await copy(' \n ', true)
      expect(writeText).toHaveBeenCalledTimes(1)
    })
  })
})
