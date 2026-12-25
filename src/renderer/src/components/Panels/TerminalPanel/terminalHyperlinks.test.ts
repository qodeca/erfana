// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTerminalLinkHandler } from './terminalPanel.logic'
import { terminalHover } from '../../../services/terminalHover'
import { newTerminalLinkOptions, openTerminalHyperlink, openWebLinkIn, terminalWebLinkHover } from './terminalLinks'

vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const URL_A = 'https://a.test/'
const URL_B = 'https://b.test/'
const click = (init: MouseEventInit = {}): MouseEvent => new MouseEvent('click', init)
const makeDeps = () => ({
  isMac: () => true,
  openExternal: vi.fn(async (_url: string) => undefined),
  openInTab: vi.fn(async (_url: string) => true)
})

describe('openTerminalHyperlink (OSC 8 links)', () => {
  it('opens an accepted link in a tab, and a refused one nowhere', async () => {
    const deps = makeDeps()
    await openTerminalHyperlink(URL_A, click(), () => true, deps)
    await openTerminalHyperlink(URL_B, click(), () => false, deps)
    expect(deps.openInTab.mock.calls).toEqual([[URL_A]])
    expect(deps.openExternal).not.toHaveBeenCalled()
  })

  it('Cmd-click goes to the system browser', async () => {
    const deps = makeDeps()
    await openTerminalHyperlink(URL_A, click({ metaKey: true }), () => true, deps)
    expect(deps.openExternal).toHaveBeenCalledWith(URL_A)
    expect(deps.openInTab).not.toHaveBeenCalled()
  })
})

describe('the link under the pointer (right-click menu)', () => {
  it('is the hovered link until the pointer leaves, and never one of a previous terminal', () => {
    terminalWebLinkHover.hover(click(), URL_A)
    expect(terminalHover.current).toEqual({ kind: 'web', url: URL_A, hyperlink: false })
    terminalWebLinkHover.leave()
    expect(terminalHover.current).toBeNull()
    terminalWebLinkHover.hover(click(), URL_A)
    newTerminalLinkOptions()
    expect(terminalHover.current).toBeNull()
  })

  it('a right-click does not open the link; a left click does', () => {
    const openLink = vi.fn(async () => undefined)
    const handler = createTerminalLinkHandler(openLink, vi.fn())
    handler(click({ button: 2 }), URL_A)
    expect(openLink).not.toHaveBeenCalled()
    handler(click(), URL_A)
    expect(openLink).toHaveBeenCalledTimes(1)
  })
})

describe('openWebLinkIn (right-click menu)', () => {
  const openExternal = vi.fn(async () => undefined)
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('asks about a hyperlink until it is accepted once, and never about a plain link', async () => {
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
    vi.stubGlobal('confirm', confirm)
    vi.spyOn(window, 'electron', 'get').mockReturnValue({ shell: { openExternal } } as unknown as typeof window.electron)

    await openWebLinkIn({ kind: 'web', url: URL_A, hyperlink: false }, 'system')
    expect(confirm).not.toHaveBeenCalled()
    for (let i = 0; i < 3; i++) await openWebLinkIn({ kind: 'web', url: URL_B, hyperlink: true }, 'system')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(URL_B))
    expect(openExternal.mock.calls).toEqual([[URL_A], [URL_B], [URL_B]])
  })
})
