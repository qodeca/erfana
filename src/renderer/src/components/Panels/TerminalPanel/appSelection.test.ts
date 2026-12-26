// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Terminal } from '@xterm/xterm'

const platform = vi.hoisted(() => ({ mac: true }))
vi.mock('../../../utils/platform', () => ({ isMacOS: () => platform.mac, isWindows: () => !platform.mac }))

import { readAppSelection, trackAppSelection } from './appSelection'

const MOUSE_ON = '\x1b[?1002h\x1b[?1006h'
/** Ten px per column and row, so cell (c, r) is at (c * 10 + 5, r * 10 + 5). */
const COLS = 20
const ROWS = 4

describe('the selection of a program that owns the mouse', () => {
  let xterm: Terminal
  let element: HTMLElement
  const write = (data: string): Promise<void> => new Promise((done) => xterm.write(data, done))
  const mouse = (type: string, col: number, row: number, init: MouseEventInit = {}): void => {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: col * 10 + 5, clientY: row * 10 + 5, ...init }))
  }
  const selected = (): string | null => readAppSelection(xterm)?.text ?? null

  beforeEach(() => {
    // A real buffer; the element is a stand-in, because jsdom has no layout.
    xterm = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true })
    element = document.createElement('div')
    const screen = document.createElement('div')
    screen.className = 'xterm-screen'
    screen.getBoundingClientRect = () => new DOMRect(0, 0, COLS * 10, ROWS * 10)
    element.append(screen)
    document.body.append(element)
    Object.defineProperty(xterm, 'element', { value: element })
    trackAppSelection(xterm)
  })
  afterEach(() => {
    xterm.dispose()
    element.remove()
  })

  it('is the text a drag covered, in either direction, over several rows', async () => {
    await write(`${MOUSE_ON}hello world\r\nsecond row`)
    mouse('mousedown', 6, 0)
    mouse('mouseup', 5, 1)
    expect(selected()).toBe('world\nsecond')
    mouse('mousedown', 4, 0)
    mouse('mouseup', 0, 0)
    expect(selected()).toBe('hello')
  })

  it('is the highlighted run a double-click picked', async () => {
    await write(`${MOUSE_ON}one \x1b[44mtwo\x1b[0m three`)
    mouse('mousedown', 5, 0, { detail: 2 })
    mouse('mouseup', 5, 0, { detail: 2 })
    expect(selected()).toBe('two')
  })

  it('is gone after a plain click or a key, and a right-click keeps it', async () => {
    await write(`${MOUSE_ON}hello`)
    const drag = (): void => {
      mouse('mousedown', 0, 0)
      mouse('mouseup', 4, 0)
    }
    drag()
    mouse('mousedown', 2, 0, { button: 2 })
    expect(selected()).toBe('hello')
    mouse('mousedown', 1, 0)
    mouse('mouseup', 1, 0, { detail: 1 })
    expect(selected()).toBeNull()
    drag()
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(selected()).toBeNull()
  })

  it.each([
    ['stops tracking the mouse', '\x1b[?1002l'],
    ['leaves its screen', '\x1b[?1049l']
  ])('is gone when the program %s, also when it starts again', async (_name, output) => {
    await write(`\x1b[?1049h${MOUSE_ON}hello`)
    mouse('mousedown', 0, 0)
    mouse('mouseup', 4, 0)
    expect(selected()).toBe('hello')
    await write(output)
    expect(selected()).toBeNull()
    await write(`\x1b[?1049h${MOUSE_ON}`)
    expect(selected()).toBeNull()
  })

  it('a plain click selects nothing after a drag whose release never came', async () => {
    await write(`${MOUSE_ON}hello world`)
    mouse('mousedown', 0, 0)
    mouse('mousedown', 8, 0)
    mouse('mouseup', 8, 0, { detail: 1 })
    expect(selected()).toBeNull()
  })

  it.each([
    ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
    ['the terminal closes', () => xterm.dispose()]
  ])('stops to follow a drag when %s before its release', async (_when, end) => {
    await write(`\x1b[?1049h${MOUSE_ON}hello`)
    mouse('mousedown', 0, 0)
    end()
    mouse('mouseup', 4, 0)
    expect(selected()).toBeNull()
  })

  it('keeps a finished selection when the window loses the focus', async () => {
    await write(`${MOUSE_ON}hello`)
    mouse('mousedown', 0, 0)
    mouse('mouseup', 4, 0)
    window.dispatchEvent(new Event('blur'))
    expect(selected()).toBe('hello')
  })

  it('ends a drag with the left button only', async () => {
    await write(`${MOUSE_ON}hello world`)
    mouse('mousedown', 0, 0)
    mouse('mouseup', 2, 0, { button: 2 })
    expect(selected()).toBeNull()
    mouse('mouseup', 4, 0)
    expect(selected()).toBe('hello')
  })

  it('is nothing while xterm owns the mouse', async () => {
    await write('hello')
    mouse('mousedown', 0, 0)
    mouse('mouseup', 4, 0)
    expect(selected()).toBeNull()
  })

  describe('when the program scrolls during the drag', () => {
    const ALTERNATE = '\x1b[?1049h'
    const HEIGHT = 8
    /** Draws a title, `HEIGHT` lines of the text from `top` on, and a status row. */
    const draw = (top: number): Promise<void> =>
      write(['Title', ...Array.from({ length: HEIGHT }, (_, i) => `line ${top + i}`), `at ${top}`]
        .map((text, row) => `\x1b[${row + 1};1H\x1b[2K${text}`).join(''))
    const expected = (from: number, to: number): string =>
      Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}`).join('\n')

    beforeEach(async () => {
      xterm.resize(COLS, HEIGHT + 2)
      element.querySelector('div')!.getBoundingClientRect = () => new DOMRect(0, 0, COLS * 10, (HEIGHT + 2) * 10)
      await write(`${ALTERNATE}${MOUSE_ON}`)
      await draw(0)
    })

    it('has the rows that left the screen, to the edge the drag ended on', async () => {
      mouse('mousedown', 0, 2)
      for (const top of [1, 2, 4, 7, 10]) await draw(top)
      mouse('mouseup', 6, HEIGHT)
      expect(selected()).toBe(expected(1, 17))
    })

    it('waits for the end of a redraw the program marks as one', async () => {
      await draw(10)
      mouse('mousedown', 6, HEIGHT)
      await write('\x1b[?2026h')
      // The upper half has moved, the lower half not yet
      for (let row = 1; row <= 5; row++) await write(`\x1b[${row + 1};1H\x1b[2Kline ${8 + row}`)
      await draw(9)
      await write('\x1b[?2026l')
      mouse('mouseup', 0, 1)
      expect(selected()).toBe(expected(9, 17))
    })

    it('has the visible cells, as before, when the scroll cannot be followed', async () => {
      mouse('mousedown', 0, 1)
      await draw(50)
      mouse('mouseup', 6, 2)
      expect(readAppSelection(xterm)).toEqual({ text: expected(50, 51), visibleOnly: true })
    })

    it('is complete when only the rows beside it changed', async () => {
      mouse('mousedown', 0, 1)
      // A panel opens over the lower half; the drag's rows stay
      await write(Array.from({ length: 5 }, (_, i) => `\x1b[${5 + i};1H\x1b[2Kpanel ${i}`).join(''))
      mouse('mouseup', 6, 2)
      expect(readAppSelection(xterm)).toEqual({ text: expected(0, 1), visibleOnly: false })
    })

    it('stops following when the button is released', async () => {
      mouse('mousedown', 0, 1)
      mouse('mouseup', 6, 2)
      await draw(3)
      expect(selected()).toBe(expected(0, 1))
    })
  })

  describe('and a key', () => {
    const press = (init: KeyboardEventInit): void => {
      element.dispatchEvent(new KeyboardEvent('keydown', init))
    }
    const C = { key: 'c' }
    beforeEach(async () => {
      platform.mac = true
      await write(`${MOUSE_ON}hello`)
      mouse('mousedown', 0, 0)
      mouse('mouseup', 4, 0)
    })

    it.each<[string, boolean, KeyboardEventInit[]]>([
      ['a modifier alone', true, [{ key: 'Shift' }, { key: 'Control' }, { key: 'Meta' }]],
      ['Shift+F10, which opens the menu with Copy,', false, [{ key: 'Shift' }, { key: 'F10', shiftKey: true }]],
      ['the Menu key', false, [{ key: 'ContextMenu' }]],
      ['Cmd+C on macOS', true, [{ key: 'Meta' }, { ...C, metaKey: true }]],
      ['Ctrl+Shift+C on Windows and Linux', false, [{ key: 'C', ctrlKey: true, shiftKey: true }]]
    ])('stays after %s, which the program does not get', (_name, mac, keys) => {
      platform.mac = mac
      keys.forEach(press)
      expect(selected()).toBe('hello')
    })

    it.each([true, false])('is gone after Ctrl+C, the interrupt (macOS: %s)', (mac) => {
      platform.mac = mac
      press({ key: 'Control' })
      press({ ...C, ctrlKey: true })
      expect(selected()).toBeNull()
    })
  })
})
