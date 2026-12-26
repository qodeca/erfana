// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** What a native question may show of an address or a path. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: vi.fn() }, dialog: { showMessageBox: vi.fn() } }))

import { printable, shownAddress, shownPath } from './openQuestion'

describe('the text of a question', () => {
  it.each([
    ['a line separator', '\u2028'],
    ['a paragraph separator', '\u2029'],
    ['a line feed', '\n'],
    ['a direction override', '\u202E'],
    ['a zero-width space', '\u200B']
  ])('replaces %s, so a name adds no line and hides nothing', (_what, character) => {
    const text = `/h/a${character}Cancel.md`
    for (const show of [printable, shownAddress, shownPath]) expect(show(text)).toBe('/h/a\uFFFDCancel.md')
  })

  it('leaves spaces, accents and emoji as they are', () => {
    expect(printable('/h/Za\u017C\u00F3\u0142\u0107 g\u0119\u015Bl\u0105 \u{1F600}.md')).toBe('/h/Za\u017C\u00F3\u0142\u0107 g\u0119\u015Bl\u0105 \u{1F600}.md')
  })
})
