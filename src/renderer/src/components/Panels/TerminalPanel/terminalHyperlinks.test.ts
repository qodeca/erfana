// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { Terminal, type ILink } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTerminalLinkHandler } from './terminalPanel.logic'
import { terminalHover } from '../../../services/terminalHover'
import { HyperlinkFilterAddon } from './hyperlinkFilterAddon'
import { openMenuAtCursor } from './terminalLinkAtCursor'
import type { TerminalMenuTarget } from './terminalMenuTarget'
import { loadTerminalLinkAddons, newTerminalLinkOptions, openTerminalHyperlink, openWebLinkIn, terminalWebLinkHover } from './terminalLinks'

const { confirmHyperlink, resolveFileLink, openBrowserTabAt } = vi.hoisted(() => ({
  confirmHyperlink: vi.fn(),
  resolveFileLink: vi.fn(),
  openBrowserTabAt: vi.fn(async (..._args: unknown[]) => true)
}))
vi.mock('../../../utils/openBrowserTabAt', () => ({ openBrowserTabAt }))
vi.mock('../../../services/terminalGateway', () => ({ terminalGateway: { confirmHyperlink, resolveFileLink } }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const URL_A = 'https://a.test/'
const URL_B = 'https://b.test/'
const FILE_URL = 'file:///p/a.md'
const click = (init: MouseEventInit = {}): MouseEvent => new MouseEvent('click', init)
const makeDeps = () => ({
  isMac: () => true,
  openExternal: vi.fn(async (_url: string) => undefined),
  openInTab: vi.fn(async (_url: string) => true)
})

beforeEach(() => {
  vi.clearAllMocks()
  terminalHover.leave()
})

describe('openTerminalHyperlink (OSC 8 links)', () => {
  it('opens an accepted link in a tab, and a refused one nowhere', async () => {
    const deps = makeDeps()
    await openTerminalHyperlink(URL_A, click(), async () => true, deps)
    await openTerminalHyperlink(URL_B, click(), async () => false, deps)
    expect(deps.openInTab.mock.calls).toEqual([[URL_A]])
    expect(deps.openExternal).not.toHaveBeenCalled()
  })

  it('Cmd-click goes to the system browser', async () => {
    const deps = makeDeps()
    await openTerminalHyperlink(URL_A, click({ metaKey: true }), async () => true, deps)
    expect(deps.openExternal).toHaveBeenCalledWith(URL_A)
    expect(deps.openInTab).not.toHaveBeenCalled()
  })
})

describe('the link under the pointer (right-click menu)', () => {
  /** Point at a hyperlink the way xterm reports it. */
  const hover = (url: string): void => newTerminalLinkOptions().linkHandler?.hover?.(click(), url, {} as never)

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

  it('a web hyperlink is marked as one, so the menu asks too', () => {
    hover(URL_A)
    expect(terminalHover.current).toEqual({ kind: 'web', url: URL_A, hyperlink: true })
  })

  it('a file:// hyperlink is a file, with its path once main has named it', async () => {
    resolveFileLink.mockResolvedValue({ path: '/p/a.md' })
    hover(FILE_URL)
    expect(terminalHover.current).toMatchObject({ kind: 'file', text: FILE_URL, path: null })
    await vi.waitFor(() => expect(terminalHover.current).toMatchObject({ kind: 'file', path: '/p/a.md' }))
  })

  it('a file on another computer is no link for the menu, nor is another scheme', async () => {
    resolveFileLink.mockResolvedValue({ refused: 'host' })
    hover('file://elsewhere.test/p/a.md')
    await vi.waitFor(() => expect(terminalHover.current).toBeNull())
    hover('mailto:a@b.test')
    expect(terminalHover.current).toBeNull()
  })

  it('a late answer does not replace the link the pointer has moved to', async () => {
    let answer!: (target: { path: string }) => void
    resolveFileLink.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    hover(FILE_URL)
    terminalWebLinkHover.hover(click(), URL_A)
    answer({ path: '/p/a.md' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(terminalHover.current).toMatchObject({ kind: 'web', url: URL_A })
  })
})

describe('openWebLinkIn (right-click menu)', () => {
  const openExternal = vi.fn(async () => undefined)
  beforeEach(() => {
    vi.spyOn(window, 'electron', 'get').mockReturnValue({ shell: { openExternal } } as unknown as typeof window.electron)
  })
  afterEach(() => vi.restoreAllMocks())

  it('asks main about a hyperlink and opens only an accepted one; never asks about a plain link', async () => {
    await openWebLinkIn({ kind: 'web', url: URL_A, hyperlink: false }, 'system')
    expect(confirmHyperlink).not.toHaveBeenCalled()
    confirmHyperlink.mockResolvedValueOnce({ status: 'cancelled' }).mockResolvedValueOnce({ status: 'accepted' })
    for (let i = 0; i < 2; i++) await openWebLinkIn({ kind: 'web', url: URL_B, hyperlink: true }, 'system')
    expect(confirmHyperlink.mock.calls).toEqual([[{ url: URL_B }], [{ url: URL_B }]])
    expect(openExternal.mock.calls).toEqual([[URL_A], [URL_B]])
  })

  it('fails when main refuses the address, so the caller can say so', async () => {
    confirmHyperlink.mockResolvedValue({ status: 'refused' })
    await expect(openWebLinkIn({ kind: 'web', url: URL_B, hyperlink: true }, 'tab')).rejects.toThrow()
    expect(openExternal).not.toHaveBeenCalled()
  })
})

describe('HyperlinkFilterAddon', () => {
  const link = (address: string, text: string): string => `\x1b]8;;${address}\x07${text}\x1b]8;;\x07`

  /** The hyperlink addresses that reach xterm, in a real terminal; '' ends a link. */
  async function reaching(output: string): Promise<string[]> {
    const terminal = new Terminal({ allowProposedApi: true })
    const seen: string[] = []
    // Registered first, so it is asked only for what the filter lets through
    terminal.parser.registerOscHandler(8, (data) => {
      seen.push(data.slice(data.indexOf(';') + 1))
      return false
    })
    terminal.loadAddon(new HyperlinkFilterAddon())
    await new Promise<void>((resolve) => terminal.write(output, resolve))
    terminal.dispose()
    return seen.filter((address) => address !== '')
  }

  it('lets web and file links through, and no other scheme', async () => {
    const output = ['http://a.test/', URL_A, FILE_URL, 'vscode://file/p/a.ts', 'mailto:a@b.test', 'javascript:alert(1)', 'nothing']
      .map((address) => link(address, 'text'))
      .join(' ')
    await expect(reaching(output)).resolves.toEqual(['http://a.test/', URL_A, FILE_URL])
  })

  it('a link that follows an unfinished one always ends it', async () => {
    await expect(reaching(`\x1b]8;;${URL_A}\x07a\x1b]8;;vscode://file/b\x07b`)).resolves.toEqual([URL_A, 'vscode://file/b'])
  })
})

describe('loadTerminalLinkAddons, in a real terminal', () => {
  let terminal: Terminal
  const write = (output: string): Promise<void> => new Promise((resolve) => terminal.write(output, resolve))
  beforeEach(() => {
    terminal = new Terminal({ allowProposedApi: true, cols: 40, rows: 5 })
  })
  afterEach(() => terminal.dispose())

  it('drops a hyperlink of another scheme and keeps its text', async () => {
    const reached = vi.fn((_data: string) => false)
    terminal.parser.registerOscHandler(8, reached)
    loadTerminalLinkAddons(terminal)
    await write('\x1b]8;;vscode://file/p/a.ts\x07src/a.ts\x1b]8;;\x07')
    expect(reached.mock.calls.flat().filter((data) => data !== ';')).toEqual([])
    expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe('src/a.ts')
  })

  it('a click on a web address opens a browser tab, never a window of the addon', async () => {
    const register = vi.spyOn(terminal, 'registerLinkProvider')
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    loadTerminalLinkAddons(terminal)
    await write(`open ${URL_A}`)
    const [[provider]] = register.mock.calls
    const [link] = await new Promise<ILink[]>((resolve) => provider.provideLinks(1, (links) => resolve(links ?? [])))
    link.activate(click(), link.text)
    await vi.waitFor(() => expect(openBrowserTabAt).toHaveBeenCalledTimes(1))
    expect(openBrowserTabAt.mock.calls[0][1]).toEqual({ kind: 'url', url: URL_A, source: 'terminalLink' })
    expect(openWindow).not.toHaveBeenCalled()
    openWindow.mockRestore()
  })

  it('lets the menu key find a web address', async () => {
    loadTerminalLinkAddons(terminal)
    await write(`open ${URL_A}`)
    const target = await new Promise<TerminalMenuTarget>((resolve) => openMenuAtCursor(terminal, resolve))
    expect(target.link).toEqual({ kind: 'web', url: URL_A, hyperlink: false })
  })
})
