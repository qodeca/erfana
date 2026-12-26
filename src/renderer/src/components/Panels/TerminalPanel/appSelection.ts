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
import { isContextMenuKey } from '../../ContextMenu/contextMenuKey'
import { DragScroll } from './dragScroll.logic'

interface Cell {
  readonly col: number
  /** Absolute buffer line */
  readonly line: number
}

/** What the program shows as selected. */
export interface AppSelection {
  readonly text: string
  /** The program scrolled during the drag and the scroll could not be followed: `text` is only what is on the screen */
  readonly visibleOnly: boolean
}

/** Per terminal: reads its program's selection now. */
const readers = new WeakMap<Terminal, () => AppSelection | null>()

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
function followDrag(xterm: Terminal, start: Cell): IDisposable & { textTo(end: Cell): string | null; missesRows(): boolean } {
  const buffer = xterm.buffer.active
  // On the normal screen the rows that scroll away stay in the scrollback, at their own line
  if (buffer.type !== 'alternate') return { dispose: () => undefined, textTo: () => null, missesRows: () => false }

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
    },
    missesRows: () => scroll.missesRows(start.line, readRow(start.line))
  }
}

const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'])

/**
 * Whether the program never gets this key, so its selection stays: a modifier
 * alone, the copy shortcut, or the key of the menu that offers Copy. Ctrl+C
 * counts as copy only for xterm's own selection; here it interrupts the program.
 */
function keepsSelection(event: KeyboardEvent): boolean {
  return MODIFIER_KEYS.has(event.key) || isContextMenuKey(event) || getClipboardAction(event, isMacOS()) === 'copy'
}

/**
 * Start remembering the program's selection in an opened terminal, until the
 * terminal is disposed. The listeners sit on its own element and go with it.
 *
 * @param xterm - The terminal, after `open()`
 */
export function trackAppSelection(xterm: Terminal): void {
  const element = xterm.element
  if (!element) return
  let read: (() => AppSelection) | null = null
  let drag: AbortController | null = null
  /** Tell when the program gives up the screen or the mouse; there from the drag to the end of its selection */
  let endings: IDisposable[] = []
  readers.set(xterm, () => {
    const selection = read?.()
    return selection?.text ? selection : null
  })
  const forget = (): void => {
    drag?.abort()
    drag = null
    read = null
    endings.forEach((ending) => ending.dispose())
    endings = []
  }
  // xterm tells its end to its add-ons only
  xterm.loadAddon({ activate: () => undefined, dispose: forget })

  element.addEventListener('keydown', (event) => {
    if (!keepsSelection(event)) read = null
  }, true)
  element.addEventListener('mousedown', (down) => {
    if (down.button !== 0) return
    // With the drag before it, when its button was released where no event reached us
    forget()
    if (xterm.modes.mouseTrackingMode === 'none') return
    const start = cellAt(xterm, down)
    if (!start) return
    const following = followDrag(xterm, start)
    const thisDrag = new AbortController()
    drag = thisDrag
    endings = [
      xterm.buffer.onBufferChange(forget),
      xterm.onWriteParsed(() => {
        if (xterm.modes.mouseTrackingMode === 'none') forget()
      })
    ]
    thisDrag.signal.addEventListener('abort', () => following.dispose(), { once: true })
    // Released outside the window: no event says so, and nothing must follow the screen meanwhile
    window.addEventListener('blur', forget, { signal: thisDrag.signal })
    // On the document: a drag may end outside the terminal
    document.addEventListener('mouseup', (up) => {
      if (up.button !== 0) return
      thisDrag.abort()
      const end = cellAt(xterm, up)
      if (!end) return
      // Read now: the screen may scroll before the menu opens
      const scrolled = following.textTo(end)
      if (scrolled !== null) {
        read = () => ({ text: scrolled, visibleOnly: false })
      } else if (end.col !== start.col || end.line !== start.line) {
        const visible = { text: textBetween(xterm, start, end), visibleOnly: following.missesRows() }
        read = () => visible
      } else if (up.detail > 1) {
        // Read later: the program draws the word or line it picked after this
        read = () => ({ text: highlightedRun(xterm, end), visibleOnly: false })
      }
    }, { capture: true, signal: thisDrag.signal })
  }, true)
}

/**
 * What the program in `xterm` shows as selected, or null when it has nothing
 * selected or xterm owns the mouse.
 */
export function readAppSelection(xterm: Terminal): AppSelection | null {
  return readers.get(xterm)?.() ?? null
}
