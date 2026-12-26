// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Reading a line that xterm itself wrapped, from a real xterm buffer (`terminalRowText.ts`). */
import { Terminal } from '@xterm/xterm'
import { describe, expect, it } from 'vitest'
import { readRowText } from './terminalRowText'

describe('readRowText on a line that xterm wrapped', () => {
  it.each([
    ['just behind a space', 8],
    ['just before a space', 7],
    ['inside a name', 5]
  ])('keeps the space in a name when the row ends %s', async (_where, cols) => {
    const xterm = new Terminal({ cols, rows: 6, allowProposedApi: true })
    await new Promise<void>((done) => xterm.write('/tmp/my file.md', done))
    expect(xterm.buffer.active.getLine(1)?.isWrapped).toBe(true)
    expect(readRowText(xterm.buffer.active, 1)?.text).toBe('/tmp/my file.md')
    xterm.dispose()
  })
})
