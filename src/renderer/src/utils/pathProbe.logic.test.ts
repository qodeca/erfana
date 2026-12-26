// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { findPathWrapGroup } from './cliWrapJoin.logic'
import { findRealFiles, type ProbeText } from './pathProbe.logic'

const row = (text: string): ProbeText => ({ text, segments: null, crossingOnly: false })
const disk = (...files: string[]) => vi.fn(async (path: string) => (files.includes(path) ? path : null))
async function paths(source: ProbeText, find: (path: string) => Promise<string | null>): Promise<string[]> {
  return (await findRealFiles(source, find)).map((file) => file.absolutePath)
}

describe('findRealFiles', () => {
  it.each([
    ['a home path', '- ~/.claude/CLAUDE.md', '~/.claude/CLAUDE.md'],
    ['spaces in the name', '- Spaces: /t/file with spaces.md', '/t/file with spaces.md'],
    ['spaces in a folder', '/t/folder with spaces/inside.md is new', '/t/folder with spaces/inside.md'],
    ['Polish letters', '/t/zażółć/gęś.md', '/t/zażółć/gęś.md'],
    ['Polish letters in a relative path', 'zobacz zażółć/gęś.md', 'zażółć/gęś.md'],
    ['brackets in the name', '- /t/file(1).md', '/t/file(1).md'],
    ['brackets around the path', 'guide (/t/a.md)', '/t/a.md'],
    ['no extension', '- /t/no-extension', '/t/no-extension'],
    ['a full stop after it', 'See /t/a.md.', '/t/a.md'],
    ['a table cell', '│ Full │ /t/a.md │', '/t/a.md'],
    ['a Windows drive', 'at C:\\work\\my file.md now', 'C:\\work\\my file.md']
  ])('finds a path with %s', async (_name, text, path) => {
    expect(await paths(row(text), disk(path))).toEqual([path])
  })

  it('takes the longest reading that is a file', async () => {
    expect(await paths(row('/t/a b.md'), disk('/t/a', '/t/a b.md'))).toEqual(['/t/a b.md'])
  })

  it('finds every file in a row, and spans exactly its text', async () => {
    const text = 'cp /t/a.md:12:5 /t/b.md'
    const files = await findRealFiles(row(text), disk('/t/a.md', '/t/b.md'))
    expect(files.map(({ match }) => [text.slice(match.startIndex, match.endIndex), match.line, match.column])).toEqual([
      ['/t/a.md:12:5', 12, 5],
      ['/t/b.md', undefined, undefined]
    ])
  })

  it('asks nothing for a web address or a row with no path', async () => {
    const find = disk()
    await paths(row('see https://a.test/x/y.md and file:///t/a.md'), find)
    await paths(row('nothing to open here.'), find)
    expect(find).not.toHaveBeenCalled()
  })

  it('asks a bounded number of questions for a row full of slashes', async () => {
    const find = disk()
    await paths(row('a/b c '.repeat(200)), find)
    expect(find.mock.calls.length).toBeLessThanOrEqual(8 * 6)
  })

  it('in joined rows keeps only a path that crosses the break', async () => {
    const rows = ['/t/a.md /t/file with', '  spaces.md']
    const group = findPathWrapGroup(0, (i) => rows[i] ?? null, ' ')!
    const joined: ProbeText = { text: group.joinedText, segments: group.segments, crossingOnly: true }
    expect(await paths(joined, disk('/t/a.md', '/t/file with spaces.md'))).toEqual(['/t/file with spaces.md'])
  })
})
