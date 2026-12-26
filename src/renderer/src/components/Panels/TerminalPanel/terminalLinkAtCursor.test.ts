// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Over a real xterm buffer and the real web-links addon. */
import { Terminal, type ILinkProvider } from '@xterm/xterm'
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
