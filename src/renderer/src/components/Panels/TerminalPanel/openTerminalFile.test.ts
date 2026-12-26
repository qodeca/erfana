// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview'
import { openTerminalFile } from './openTerminalFile'

const { useFromTerminal, kindOf, openInPanel, warningToast, errorToast, log } = vi.hoisted(() => ({
  useFromTerminal: vi.fn(),
  kindOf: vi.fn(),
  openInPanel: vi.fn(),
  warningToast: vi.fn(),
  errorToast: vi.fn(),
  log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('../../../services/fileGateway', () => ({ fileGateway: { useFromTerminal } }))
vi.mock('../../../utils/resolvePanelKind', () => ({ resolvePanelKind: kindOf }))
vi.mock('../../../utils/openFileInPanel', () => ({ openFileInPanel: openInPanel }))
vi.mock('../../../utils/toastHelpers', () => ({ showWarningToast: warningToast, showErrorToast: errorToast }))
vi.mock('../../../utils/logger', () => ({ logger: log }))

const DOCKVIEW = {} as DockviewApi
const FILE = '/home/someone/a.md'

beforeEach(() => {
  vi.resetAllMocks()
  useFromTerminal.mockResolvedValue({ status: 'done' })
  kindOf.mockResolvedValue('editor')
})

describe('openTerminalFile', () => {
  it('opens at the line, and leaves the focus in the terminal for an open tab', async () => {
    await openTerminalFile(DOCKVIEW, FILE, 12, 5)
    expect(openInPanel).toHaveBeenCalledWith(DOCKVIEW, FILE, {
      kind: 'editor',
      focusOnReuse: false,
      params: { initialLine: 12, initialColumn: 5 }
    })
  })

  it('opens an eligible page as the running preview', async () => {
    kindOf.mockResolvedValue('preview')
    await openTerminalFile(DOCKVIEW, '/p/a.html')
    expect(openInPanel).toHaveBeenCalledWith(DOCKVIEW, '/p/a.html', { kind: 'preview', renderer: 'always' })
  })

  it('opens nothing when main says no, and nothing without an editor area', async () => {
    useFromTerminal.mockResolvedValue({ status: 'cancelled' })
    await openTerminalFile(DOCKVIEW, FILE)
    useFromTerminal.mockClear()
    await openTerminalFile(null, FILE)
    expect(useFromTerminal).not.toHaveBeenCalled()
    expect(openInPanel).not.toHaveBeenCalled()
    expect(warningToast.mock.calls).toEqual([['Editor not ready', 'Wait a moment, then select the file again.']])
  })

  it.each([
    ['main does not answer', () => useFromTerminal.mockRejectedValue(new TypeError(`no ${FILE}`))],
    ['the panel does not open', () => openInPanel.mockImplementation(() => { throw new TypeError(`no ${FILE}`) })]
  ])('says so when %s, and logs the error name only', async (_name, arrange) => {
    arrange()
    await expect(openTerminalFile(DOCKVIEW, FILE)).resolves.toBeUndefined()
    expect(errorToast.mock.calls).toEqual([['File not opened', 'Erfana could not open this file. Try again.']])
    expect(log.warn).toHaveBeenCalledWith('Terminal file not opened', { error: 'TypeError' })
  })

  it('never logs the path', async () => {
    await openTerminalFile(DOCKVIEW, FILE)
    useFromTerminal.mockRejectedValue(new Error(FILE))
    await openTerminalFile(DOCKVIEW, FILE)
    expect(log.info).toHaveBeenCalledTimes(1)
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls])).not.toContain('someone')
  })
})
