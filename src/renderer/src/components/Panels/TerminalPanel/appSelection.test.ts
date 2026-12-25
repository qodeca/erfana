// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Terminal } from '@xterm/xterm'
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
  const selected = (): string | null => readAppSelection(xterm)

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

  it('is nothing while xterm owns the mouse', async () => {
    await write('hello')
    mouse('mousedown', 0, 0)
    mouse('mouseup', 4, 0)
    expect(selected()).toBeNull()
  })
})
