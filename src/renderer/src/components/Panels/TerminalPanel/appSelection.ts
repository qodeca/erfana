// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Text selected by the program in the terminal, not by xterm.
 *
 * A full-screen program that captures the mouse (Claude Code's fullscreen mode)
 * draws its own selection. xterm then has none, so the right-click menu's Copy
 * was greyed out over text the user sees selected. This remembers what a drag
 * covered, or which cell a double or triple click hit, and reads the text from
 * the screen. When the program scrolls during the drag, the rows that left the
 * screen belong to it too (`dragScroll.logic.ts`).
 *
 * @module TerminalPanel/appSelection
 */
import type { IBufferCell, IDisposable, Terminal } from '@xterm/xterm'
import { isMacOS } from '../../../utils/platform'
import { getClipboardAction } from '../../../utils/terminalClipboard.logic'
import { DragScroll } from './dragScroll.logic'

interface Cell {
  readonly col: number
  /** Absolute buffer line */
  readonly line: number
}

/** Per terminal: reads its program's selection now. */
const readers = new WeakMap<Terminal, () => string | null>()

function cellAt(xterm: Terminal, event: MouseEvent): Cell | null {
  const rect = xterm.element?.querySelector('.xterm-screen')?.getBoundingClientRect()
  if (!rect || rect.width === 0 || rect.height === 0) return null
  const clamp = (value: number, max: number): number => Math.min(Math.max(Math.floor(value), 0), max - 1)
  return {
    col: clamp(((event.clientX - rect.left) / rect.width) * xterm.cols, xterm.cols),
    line: xterm.buffer.active.viewportY + clamp(((event.clientY - rect.top) / rect.height) * xterm.rows, xterm.rows)
  }
}

/** The screen text from one cell to another, both included, in reading order. */
function textBetween(xterm: Terminal, a: Cell, b: Cell): string {
  const [from, to] = a.line < b.line || (a.line === b.line && a.col <= b.col) ? [a, b] : [b, a]
  const rows: string[] = []
  for (let y = from.line; y <= to.line; y++) {
    const row = xterm.buffer.active.getLine(y)
    rows.push(row?.translateToString(true, y === from.line ? from.col : 0, y === to.line ? to.col + 1 : xterm.cols) ?? '')
  }
  return rows.join('\n')
}

/** The run of cells around `cell` that share its highlight; empty when it has none. */
function highlightedRun(xterm: Terminal, cell: Cell): string {
  const row = xterm.buffer.active.getLine(cell.line)
  const at = row?.getCell(cell.col)
  if (!row || !at || (at.isBgDefault() && !at.isInverse())) return ''
  const look = (c: IBufferCell): string => `${c.getBgColorMode()}/${c.getBgColor()}/${c.isInverse()}`
  const wanted = look(at)
  const same = (col: number): boolean => {
    const c = row.getCell(col)
    return c !== undefined && look(c) === wanted
  }
  let start = cell.col
  let end = cell.col
  while (start > 0 && same(start - 1)) start--
  while (end < xterm.cols - 1 && same(end + 1)) end++
  return row.translateToString(true, start, end + 1)
}

/** Follows a program's scrolling from the start of a drag at `start`. */
function followDrag(xterm: Terminal, start: Cell): IDisposable & { textTo(end: Cell): string | null } {
  const buffer = xterm.buffer.active
  // On the normal screen the rows that scroll away stay in the scrollback, at their own line
  if (buffer.type !== 'alternate') return { dispose: () => undefined, textTo: () => null }

  const readRow = (row: number, from?: number, to?: number): string => buffer.getLine(row)?.translateToString(true, from, to) ?? ''
  const readScreen = (): string[] => Array.from({ length: xterm.rows }, (_, row) => readRow(row))
  const from = {
    row: start.line,
    col: start.col,
    head: readRow(start.line, 0, start.col + 1),
    tail: readRow(start.line, start.col)
  }
  const scroll = new DragScroll(readScreen())
  const written = xterm.onWriteParsed(() => {
    // In this mode the program says itself that its redraw is not finished
    if (!xterm.modes.synchronizedOutputMode) scroll.see(readScreen())
  })
  return {
    dispose: () => written.dispose(),
    textTo: (end) => {
      if (xterm.buffer.active.type !== 'alternate') return null
      scroll.see(readScreen())
      return scroll.text(from, { row: end.line, col: end.col }, readRow)
    }
  }
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'])

/**
 * Whether the program never gets this key, so its selection stays: a modifier
 * alone, or the copy shortcut. Ctrl+C counts as copy only for xterm's own
 * selection; here it interrupts the program.
 */
function keepsSelection(event: KeyboardEvent): boolean {
  return MODIFIER_KEYS.has(event.key) || getClipboardAction(event, isMacOS()) === 'copy'
}

/**
 * Start remembering the program's selection in an opened terminal. The
 * listeners sit on the terminal's own element and go with it.
 *
 * @param xterm - The terminal, after `open()`
 */
export function trackAppSelection(xterm: Terminal): void {
  const element = xterm.element
  if (!element) return
  let read: (() => string) | null = null
  let following: IDisposable | null = null
  readers.set(xterm, () => read?.() || null)

  element.addEventListener('keydown', (event) => {
    if (!keepsSelection(event)) read = null
  }, true)
  element.addEventListener('mousedown', (down) => {
    if (down.button !== 0) return
    read = null
    // Still there when the button was released where no event reached us
    following?.dispose()
    if (xterm.modes.mouseTrackingMode === 'none') return
    const start = cellAt(xterm, down)
    if (!start) return
    const drag = followDrag(xterm, start)
    following = drag
    // On the document: a drag may end outside the terminal
    document.addEventListener('mouseup', (up) => {
      drag.dispose()
      const end = cellAt(xterm, up)
      if (!end) return
      // Read now: the screen may scroll before the menu opens
      const scrolled = drag.textTo(end)
      if (scrolled !== null) {
        read = () => scrolled
      } else if (end.col !== start.col || end.line !== start.line) {
        const text = textBetween(xterm, start, end)
        read = () => text
      } else if (up.detail > 1) {
        // Read later: the program draws the word or line it picked after this
        read = () => highlightedRun(xterm, end)
      }
    }, { capture: true, once: true })
  }, true)
}

/**
 * The text the program in `xterm` shows as selected, or null when it has none
 * or xterm owns the mouse.
 */
export function readAppSelection(xterm: Terminal): string | null {
  return readers.get(xterm)?.() ?? null
}
