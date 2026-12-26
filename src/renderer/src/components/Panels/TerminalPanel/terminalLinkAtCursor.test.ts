// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Over a real xterm buffer and the real web-links addon. */
import { Terminal, type ILink, type ILinkProvider } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { terminalHover, type HoveredLink } from '../../../services/terminalHover'
import { createTerminalFileLink } from '../../../hooks/terminalFileLink'
import { LinkProvidersAddon, openMenuAtCursor } from './terminalLinkAtCursor'
import type { TerminalMenuTarget } from './terminalMenuTarget'

const URL = 'https://a.test/page'
const POINTED: HoveredLink = { kind: 'web', url: 'https://pointed.test/', hyperlink: false }

let terminal: Terminal

const write = (text: string): Promise<void> => new Promise((resolve) => terminal.write(text, resolve))
const menuTarget = (): Promise<TerminalMenuTarget> => new Promise((resolve) => openMenuAtCursor(terminal, resolve))

/** A provider that finds `a.md` in the first row, at columns 5 to 8. */
const fileProvider: ILinkProvider = {
  provideLinks: (y, callback) =>
    callback(
      y === 1
        ? [createTerminalFileLink({ range: { start: { x: 5, y: 1 }, end: { x: 8, y: 1 } }, text: 'a.md', path: '/p/a.md', open: vi.fn() })]
        : undefined
    )
}

beforeEach(() => {
  terminalHover.leave()
  terminal = new Terminal({ allowProposedApi: true, cols: 40, rows: 5 })
  terminal.loadAddon(new LinkProvidersAddon())
  terminal.loadAddon(
    new WebLinksAddon(vi.fn(), { hover: (_event, url) => terminalHover.enter({ kind: 'web', url, hyperlink: false }) })
  )
})
afterEach(() => {
  terminal.dispose()
  terminalHover.leave()
  vi.useRealTimers()
})

describe('openMenuAtCursor', () => {
  it('is for the link the cursor stands on, whichever provider finds it', async () => {
    terminal.registerLinkProvider(fileProvider)
    await write(`cat a.md ${URL}\x1b[1;6H`)
    expect((await menuTarget()).link).toMatchObject({ kind: 'file', path: '/p/a.md' })
    await write('\x1b[1;12H')
    expect((await menuTarget()).link).toMatchObject({ kind: 'web', url: URL })
  })

  it('is for the link just typed, with the cursor behind its last character', async () => {
    await write(`open ${URL}`)
    expect((await menuTarget()).link).toMatchObject({ kind: 'web', url: URL })
  })

  it.each([
    ['its first row', '\x1b[1;30H', true],
    ['its second row', '\x1b[2;3H', true],
    ['the cell behind its last character', '\x1b[2;21H', true],
    ['the cell after that', '\x1b[2;22H', false]
  ])('finds a link over two rows from %s', async (_name, moveCursor, found) => {
    // 60 characters in 40 columns: the link ends at column 20 of the second row
    const long = `https://a.test/${'x'.repeat(45)}`
    await write(`${long}${moveCursor}`)
    expect((await menuTarget()).link).toEqual(found ? { kind: 'web', url: long, hyperlink: false } : null)
  })

  it.each([
    ['on the first cell of its last character', '\x1b[1;12H'],
    ['on the second cell of it', '\x1b[1;13H'],
    ['just behind it', '\x1b[1;14H']
  ])('finds a link that ends in a wide character, with the cursor %s', async (_name, moveCursor) => {
    terminal.registerLinkProvider({
      provideLinks: (y, callback) =>
        callback([
          createTerminalFileLink({ range: { start: { x: 6, y }, end: { x: 13, y } }, text: '/p/abc报', path: '/p/abc报', open: vi.fn() })
        ])
    })
    await write(`中文 /p/abc报${moveCursor}`)
    expect((await menuTarget()).link).toMatchObject({ kind: 'file', path: '/p/abc报' })
  })

  it('takes the cursor\'s link before the pointer\'s, and leaves the pointer\'s in place', async () => {
    terminalHover.enter(POINTED)
    await write(URL)
    expect((await menuTarget()).link).toMatchObject({ url: URL })
    expect(terminalHover.current).toBe(POINTED)
  })

  it.each([
    ['at an empty prompt', `${URL}\r\n$ `],
    ['on other text', `${URL}\r\nword`]
  ])('is for the link under the pointer %s, else for none', async (_name, output) => {
    await write(output)
    expect(await menuTarget()).toEqual({ link: null, appSelection: null })
    terminalHover.enter(POINTED)
    expect((await menuTarget()).link).toBe(POINTED)
  })

  it('opens at once when there is nothing to look up', async () => {
    await write('$ ')
    const open = vi.fn()
    openMenuAtCursor(terminal, open)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('names no link when the cursor is scrolled out of view', async () => {
    await write(`${'line\r\n'.repeat(20)}${URL}`)
    terminal.scrollToTop()
    expect((await menuTarget()).link).toBeNull()
  })

  it('opens without a link when a provider does not answer, or fails', async () => {
    const silent = terminal.registerLinkProvider({ provideLinks: () => undefined })
    await write(URL)
    vi.useFakeTimers()
    const open = vi.fn()
    openMenuAtCursor(terminal, open)
    await vi.advanceTimersByTimeAsync(1000)
    expect(open.mock.calls).toEqual([[{ link: null, appSelection: null }]])
    vi.useRealTimers()

    silent.dispose()
    terminal.registerLinkProvider({ provideLinks: () => { throw new Error('broken') } })
    expect((await menuTarget()).link).toBeNull()
  })

  it('forgets a provider that was removed', async () => {
    terminal.registerLinkProvider(fileProvider).dispose()
    await write('cat a.md')
    expect((await menuTarget()).link).toBeNull()
  })
})

describe('what the pointer gets', () => {
  /** A provider that answers when it is told to, and the same one as xterm's hover has it. */
  function slowProvider() {
    const answers: (() => void)[] = []
    // Under the addon, so it sees what the addon hands to xterm
    terminal = new Terminal({ allowProposedApi: true, cols: 40, rows: 5 })
    const register = vi.spyOn(terminal, 'registerLinkProvider')
    terminal.loadAddon(new LinkProvidersAddon())
    terminal.registerLinkProvider({
      provideLinks: (y, callback) => void answers.push(() => fileProvider.provideLinks(y, callback))
    })
    const [[hover]] = register.mock.calls
    return { hover, answers }
  }
  const callback = () => vi.fn<(links: ILink[] | undefined) => void>()

  beforeEach(() => terminal.dispose())

  it('is never a late answer for a row it has left', () => {
    const { hover, answers } = slowProvider()
    const [firstRow, secondRow] = [callback(), callback()]
    hover.provideLinks(1, firstRow)
    hover.provideLinks(2, secondRow)
    answers[1]()
    answers[0]()
    expect(secondRow).toHaveBeenCalledTimes(1)
    expect(firstRow).not.toHaveBeenCalled()
  })

  it('and what the key gets do not cancel each other', async () => {
    const { hover, answers } = slowProvider()
    await write('cat a.md\x1b[1;6H')
    const [before, after] = [callback(), callback()]
    hover.provideLinks(1, before)
    const menu = menuTarget()
    answers.splice(0).forEach((answer) => answer())
    expect((await menu).link).toMatchObject({ kind: 'file', path: '/p/a.md' })
    expect(before).toHaveBeenCalledTimes(1)

    const second = menuTarget()
    hover.provideLinks(2, after)
    answers.forEach((answer) => answer())
    expect((await second).link).toMatchObject({ kind: 'file', path: '/p/a.md' })
    expect(after).toHaveBeenCalledTimes(1)
  })
})
