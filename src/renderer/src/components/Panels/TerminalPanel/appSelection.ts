// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Text selected by the program in the terminal, not by xterm.
 *
 * A full-screen program that captures the mouse (Claude Code's fullscreen mode)
 * draws its own selection. xterm then has none, so the right-click menu's Copy
 * was greyed out over text the user sees selected. This remembers what a drag
 * covered, or which cell a double or triple click hit, and reads the text from
 * the screen.
 *
 * @module TerminalPanel/appSelection
 */
import type { IBufferCell, Terminal } from '@xterm/xterm'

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
  readers.set(xterm, () => read?.() || null)

  element.addEventListener('keydown', () => { read = null }, true)
  element.addEventListener('mousedown', (down) => {
    if (down.button !== 0) return
    read = null
    if (xterm.modes.mouseTrackingMode === 'none') return
    const start = cellAt(xterm, down)
    if (!start) return
    // On the document: a drag may end outside the terminal
    document.addEventListener('mouseup', (up) => {
      const end = cellAt(xterm, up)
      if (!end) return
      if (end.col !== start.col || end.line !== start.line) {
        // Read now: the screen may scroll before the menu opens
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
