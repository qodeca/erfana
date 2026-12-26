// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the terminal menu is for when a key opens it (Shift+F10, the Menu key).
 *
 * 1. The link the text cursor stands on, or just behind: a path typed or pasted
 *    at a prompt, or one a program moved its cursor to.
 * 2. Else the link the mouse pointer rests on, as for a right-click.
 *
 * Never a link the pointer has left: the menu does not say which link it is
 * for, so "Open" would open something the user no longer looks at.
 *
 * The links come from the terminal's own link providers, so whatever a click
 * finds, the key finds too. The exception is a hyperlink a program set (OSC 8):
 * xterm has no public way to read one from a cell.
 *
 * @module TerminalPanel/terminalLinkAtCursor
 */
import type { ILink, ILinkProvider, ITerminalAddon, Terminal } from '@xterm/xterm'
import { terminalHover, type HoveredLink } from '../../../services/terminalHover'
import { terminalMenuTarget, type TerminalMenuTarget } from './terminalMenuTarget'

/** How long the menu waits for the providers; the file one asks main whether a path exists. */
const LOOKUP_TIMEOUT_MS = 300

const providersOf = new WeakMap<Terminal, Set<ILinkProvider>>()

/**
 * The provider as xterm's hover may use it: an answer to an older question is
 * dropped. xterm does not check which row an answer is for, so a late one would
 * replace the links of the row the pointer is on now.
 */
function newestAnswerOnly(provider: ILinkProvider): ILinkProvider {
  let newest = 0
  return {
    provideLinks: (row, callback) => {
      const question = ++newest
      provider.provideLinks(row, (links) => {
        if (question === newest) callback(links)
      })
    }
  }
}

/**
 * Remembers the link providers registered on a terminal, which xterm does not
 * hand out, and gives xterm only their newest answers. The lookup below asks the
 * providers themselves, so the pointer and the keyboard never cancel each other.
 * Load it before anything that registers a provider.
 */
export class LinkProvidersAddon implements ITerminalAddon {
  activate(terminal: Terminal): void {
    const providers = new Set<ILinkProvider>()
    providersOf.set(terminal, providers)
    const register = terminal.registerLinkProvider.bind(terminal)
    terminal.registerLinkProvider = (provider) => {
      const registration = register(newestAnswerOnly(provider))
      providers.add(provider)
      return {
        dispose: () => {
          providers.delete(provider)
          registration.dispose()
        }
      }
    }
  }

  dispose(): void {
    // The providers go with the terminal
  }
}

/** A cell as xterm counts them in a link's range: from 1, `y` in the whole buffer. */
interface Cell {
  readonly x: number
  readonly y: number
}

/** The cells the cursor may mean: its own, then the one before it. Empty ones and a cursor scrolled out of view name nothing. */
function cursorCells({ buffer: { active }, rows }: Terminal): Cell[] {
  const row = active.baseY + active.cursorY
  if (row < active.viewportY || row >= active.viewportY + rows) return []
  const line = active.getLine(row)
  // The second cell of a wide character holds nothing: the character is in the cell before it
  const holder = (col: number): number => (line?.getCell(col)?.getWidth() === 0 ? col - 1 : col)
  return [holder(active.cursorX), holder(active.cursorX - 1)]
    .filter((col) => col >= 0 && (line?.getCell(col)?.getChars() ?? '').trim() !== '')
    .map((col) => ({ x: col + 1, y: row + 1 }))
}

function covers({ start, end }: ILink['range'], { x, y }: Cell): boolean {
  const afterStart = y > start.y || (y === start.y && x >= start.x)
  const beforeEnd = y < end.y || (y === end.y && x <= end.x)
  return afterStart && beforeEnd
}

/** What the menu would be for with the pointer on `link`; the pointer's own link is put back. */
function asHovered(link: ILink): HoveredLink | null {
  const pointed = terminalHover.current
  terminalHover.leave()
  link.hover?.(new MouseEvent('mousemove'), link.text)
  const found = terminalHover.current
  if (pointed) terminalHover.enter(pointed)
  else terminalHover.leave()
  return found
}

async function linkAt(terminal: Terminal, cells: readonly Cell[]): Promise<HoveredLink | null> {
  const providers = [...(providersOf.get(terminal) ?? [])]
  const answers = await Promise.all(
    providers.map((provider) => new Promise<ILink[]>((resolve) => provider.provideLinks(cells[0].y, (links) => resolve(links ?? []))))
  )
  const links = answers.flat()
  for (const cell of cells) {
    const link = links.find(({ range }) => covers(range, cell))
    if (link) return asHovered(link)
  }
  return null
}

/**
 * Find what a menu opened by a key is for, then open it: at once when the cursor
 * stands on no text, else as soon as the link providers have answered.
 *
 * @param terminal - The terminal with the focus
 * @param open - Opens the menu; the caller checks that the terminal is still there
 */
export function openMenuAtCursor(terminal: Terminal, open: (target: TerminalMenuTarget) => void): void {
  const pointed = terminalMenuTarget(terminal)
  const cells = cursorCells(terminal)
  if (cells.length === 0) {
    open(pointed)
    return
  }
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS))
  void Promise.race([linkAt(terminal, cells), timeout])
    // A provider that fails names no link; the menu still opens
    .catch(() => null)
    .then((link) => open(link ? { ...pointed, link } : pointed))
}
