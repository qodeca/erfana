// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { terminalMenuActions } from './terminalMenuActions'

const { copyAppSelection, openWebLinkIn, warn, reveal, errorToast, logWarn } = vi.hoisted(() => ({
  copyAppSelection: vi.fn(async () => undefined),
  errorToast: vi.fn(),
  logWarn: vi.fn(),
  openWebLinkIn: vi.fn(async () => undefined),
  warn: vi.fn(),
  reveal: vi.fn(async () => undefined)
}))
vi.mock('../../../services/textClipboard', () => ({ textClipboard: {} }))
vi.mock('./copyAppSelection', () => ({ copyAppSelection }))
vi.mock('./terminalLinks', () => ({ openWebLinkIn, warnTerminalLinkNotOpened: warn }))
vi.mock('../../../utils/toastHelpers', () => ({ showErrorToast: errorToast }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: logWarn } }))
vi.mock('../../../utils/terminalFileAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/terminalFileAccess')>()),
  revealTerminalFile: reveal
}))

describe('terminalMenuActions', () => {
  beforeEach(() => vi.clearAllMocks())

  it("hands the program's selection to its copier", () => {
    const selection = { text: 'one', visibleOnly: true }
    terminalMenuActions.copyAppSelection(selection)
    expect(copyAppSelection).toHaveBeenCalledExactlyOnceWith(selection)
  })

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
    await vi.waitFor(() => expect(errorToast).toHaveBeenCalledWith('File not shown', 'Erfana could not show this file. Try again.'))
    expect(JSON.stringify([logWarn.mock.calls, errorToast.mock.calls])).not.toContain('someone')
  })
})
