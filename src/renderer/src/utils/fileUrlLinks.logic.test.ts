// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { detectFileUrls } from './fileUrlLinks.logic'

const found = (text: string) => detectFileUrls(text).map(({ path, line, column }) => [path, line, column])

describe('detectFileUrls', () => {
  it.each([
    ['- file:///p/log/README.md', '/p/log/README.md', undefined, undefined],
    ['Log guide (file:///p/log/README.md)', '/p/log/README.md', undefined, undefined],
    ['See file:///p/a.md.', '/p/a.md', undefined, undefined],
    ['file://localhost/p/a.md', '/p/a.md', undefined, undefined],
    ['file:///p/file(1).md', '/p/file(1).md', undefined, undefined],
    ['file:///p/my%20file.md', '/p/my file.md', undefined, undefined],
    ['file:///C:/work/a.md', 'C:/work/a.md', undefined, undefined],
    ['file:///p/a.ts:12:5', '/p/a.ts', 12, 5],
    ['file:///p/a.ts#L7', '/p/a.ts', 7, undefined],
    ['file:///p/a.html#summary', '/p/a.html', undefined, undefined],
    ['file:///p/a.html?v=2', '/p/a.html', undefined, undefined],
    // Encoded, the character belongs to the name
    ['file:///p/c%23.md?v=2', '/p/c#.md', undefined, undefined]
  ])('%s', (text, path, line, column) => {
    expect(found(text)).toEqual([[path, line, column]])
  })

  it('spans the address only, without the brackets around it', () => {
    const text = 'Log guide (file:///p/a.md)'
    const [match] = detectFileUrls(text)
    expect(text.slice(match.startIndex, match.endIndex)).toBe('file:///p/a.md')
  })

  it.each(['file://server/share/a.md', 'file:////server/share/a.md', 'file:///p/%00.md', 'file:///p/%zz.md', 'file://', 'https://a.test/a.md'])(
    'ignores %s', (text) => expect(found(text)).toEqual([])
  )
})
