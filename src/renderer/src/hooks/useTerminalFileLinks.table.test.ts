// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * File links on real terminal rows: paths a program broke inside a table cell
 * (S-07), and which rows ask main for the working folder (G-17).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { Terminal, type ILink } from '@xterm/xterm'

const disk = vi.hoisted(() => new Set<string>())
const validatePath = vi.hoisted(() => vi.fn())
const getInfo = vi.hoisted(() => vi.fn())
vi.mock('../services/fileGateway', () => ({ fileGateway: { validatePath } }))
vi.mock('../services/terminalGateway', () => ({ terminalGateway: { getInfo } }))
vi.mock('../services/projectGeneration', () => ({ getLastSeenProjectGeneration: () => 1 }))
vi.mock('../utils/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { useTerminalFileLinks } from './useTerminalFileLinks'

const COLS = 60
const onFileOpen = vi.fn()
const terminals: Terminal[] = []

/** The links of each row, from a real xterm buffer. */
async function linksPerRow(rows: string[]): Promise<ILink[][]> {
  const terminal = new Terminal({ cols: COLS, rows: 20, allowProposedApi: true })
  terminals.push(terminal)
  await new Promise<void>((done) => terminal.write(rows.join('\r\n'), done))
  const { result } = renderHook(() =>
    useTerminalFileLinks({ terminalRef: { current: terminal }, terminalId: 't', projectRoot: '/p', onFileOpen })
  )
  await waitFor(() => expect(result.current.linkProvider).not.toBeNull())
  return Promise.all(
    rows.map((_, i) => new Promise<ILink[]>((done) => result.current.linkProvider!.provideLinks(i + 1, (l) => done(l ?? []))))
  )
}
/** Each link as `text@first-last` column (1-based), so its place is checked too. */
const placed = (links: ILink[][]): string[][] =>
  links.map((row) => row.map(({ text, range }) => `${text}@${range.start.x}-${range.end.x}`))

beforeEach(() => {
  disk.clear()
  onFileOpen.mockClear()
  getInfo.mockReset().mockResolvedValue({ success: true, info: { cwd: '/p' } })
  validatePath.mockReset().mockImplementation(async ({ filePath }: { filePath: string }) =>
    disk.has(filePath) ? { exists: true, absolutePath: filePath } : { exists: false })
})
afterEach(() => {
  terminals.splice(0).forEach((terminal) => terminal.dispose())
})

describe('a path broken inside a table cell', () => {
  it.each(['│', '┃', '║', '┆', '|'])('is one link in each row, between %s borders', async (b) => {
    disk.add('/cell/reports/page-1.md')
    const links = await linksPerRow([
      `${b} Report ${b} /cell/reports/page- ${b} new  ${b}`,
      `${b}        ${b} 1.md                ${b}      ${b}`
    ])
    const path = '/cell/reports/page-1.md'
    expect(placed(links)).toEqual([[`${path}@12-30`], [`${path}@12-15`]])
    expect(links.map(([link]) => [link.range.start.y, link.range.end.y])).toEqual([[1, 1], [2, 2]])
    links[1][0].activate(new MouseEvent('click'), path)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith(path, undefined, undefined))
  })

  it('is joined between different outer and inner borders, past neighbour cells that wrap too', async () => {
    disk.add('/p/src/deep/file.ts')
    expect(placed(await linksPerRow([
      '║ some words  │ src/de │ and more ║',
      '║ in src/none │ ep/fil │ words    ║',
      '║ go on       │ e.ts:7 │ here     ║'
    ]))).toEqual([['src/deep/file.ts:7@17-22'], ['src/deep/file.ts:7@17-22'], ['src/deep/file.ts:7@17-22']])
  })

  it('is joined at a space in the name', async () => {
    disk.add('/cell/my long name.md')
    expect(placed(await linksPerRow(['│ /cell/my long │', '│ name.md       │']))).toEqual([
      ['/cell/my long name.md@3-15'], ['/cell/my long name.md@3-9']
    ])
  })

  it('keeps its place behind wide characters, in a cell before it and in its own', async () => {
    disk.add('/cell/wide/a-b.md')
    expect(placed(await linksPerRow(['│ 日本 │ 語 /cell/wide/a- │', '│ ok   │ b.md             │']))).toEqual([
      ['/cell/wide/a-b.md@13-25'], ['/cell/wide/a-b.md@10-13']
    ])
  })

  it('leaves a whole path in a cell as it was', async () => {
    disk.add('/cell/one.md')
    disk.add('/cell/two.md')
    expect(placed(await linksPerRow(['│ /cell/one.md │', '│ /cell/two.md │']))).toEqual([
      ['/cell/one.md@3-14'], ['/cell/two.md@3-14']
    ])
  })

  it.each([
    ['no such file', ['│ a │ /cell/gone- │', '│   │ 1.md        │']],
    ['the rest stands in another cell', ['│ a      │ /cell/page- │', '│ 1.md   │             │']],
    ['the borders stand elsewhere', ['│ a │ /cell/page- │', '│ a   │ 1.md      │']],
    ['the borders are of another kind', ['│ a │ /cell/page- │', '| a | 1.md        |']],
    ['a rule separates the rows', ['│ a │ /cell/page- │', '├───┼─────────────┤', '│   │ 1.md        │']],
    ['a border has no partner', ['/cell/page- │', '1.md        │']]
  ])('is not joined when %s', async (_name, rows) => {
    disk.add('/cell/page-1.md')
    expect(placed(await linksPerRow(rows))).toEqual(rows.map(() => []))
  })
})

describe('the working folder', () => {
  it.each([
    ['plain text', 'Build finished, nothing to see here.'],
    ['a table of words', '│ one │ two │'],
    ['an absolute path', 'see /cell/asked.md now'],
    ['a home path', '~/notes/asked.md']
  ])('is not asked for by a row with %s', async (_name, row) => {
    await linksPerRow([row])
    expect(getInfo).not.toHaveBeenCalled()
  })

  it('asks main nothing at all for plain text', async () => {
    await linksPerRow(['Build finished, nothing to see here.', ''])
    expect(getInfo).not.toHaveBeenCalled()
    expect(validatePath).not.toHaveBeenCalled()
  })

  it('is asked for once by a row with relative paths, which open from it', async () => {
    getInfo.mockResolvedValue({ success: true, info: { cwd: '/elsewhere' } })
    disk.add('/elsewhere/sub/x.md')
    const [[link]] = await linksPerRow(['sub/x.md sub/y.md sub/z.md'])
    expect(getInfo).toHaveBeenCalledTimes(1)
    link.activate(new MouseEvent('click'), link.text)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith('/elsewhere/sub/x.md', undefined, undefined))
  })
})

describe('a path beside characters that are not one cell each', () => {
  const PATH = '/project/file.md'
  /** The cells a link covers in its rows, as they read on the screen. */
  const covered = ({ range: { start, end } }: ILink): string => {
    const { active } = terminals.at(-1)!.buffer
    let text = ''
    for (let y = start.y; y <= end.y; y++) {
      text += active.getLine(y - 1)!.translateToString(true, y === start.y ? start.x - 1 : 0, y === end.y ? end.x : COLS)
    }
    return text
  }

  it.each([
    ['wide characters', '中文 ', PATH, '6-21'],
    ['an emoji of two UTF-16 units', '😀 ', PATH, null],
    ['a combining mark', 'cafe\u0301 ', PATH, '6-21'],
    ['letters of one cell', 'zażółć ', PATH, '8-23'],
    ['a wide character at its end', '中 ', '/project/报告', '4-16'],
    ['a combining mark at its end', '- ', '/project/cafe\u0301', '3-15']
  ])('is underlined where it stands after %s', async (_name, before, path, columns) => {
    disk.add(path)
    const links = await linksPerRow([`${before}${path} end`])
    expect(links[0].map(covered)).toEqual([path])
    if (columns) expect(placed(links)).toEqual([[`${path}@${columns}`]])
  })

  it('is one link over two rows a program broke, with wide text before it', async () => {
    disk.add('/project/报告/page-1.md')
    const links = await linksPerRow(['中文 /project/报告/page-', '  1.md 完'])
    for (const [link] of links) {
      expect(link.range).toEqual({ start: { x: 6, y: 1 }, end: { x: 6, y: 2 } })
    }
  })

  it('is one link over two rows xterm wrapped, with wide text before it', async () => {
    const path = `/project/${'x'.repeat(50)}.md`
    disk.add(path)
    // 6 columns of text, 54 of the path; its last 8 in the second row
    const [[link]] = await linksPerRow([`中文  ${path}`])
    expect(link.range).toEqual({ start: { x: 7, y: 1 }, end: { x: 8, y: 2 } })
    expect(covered(link)).toBe(path)
  })

  it('covers the whole of a wide character at the end of a table cell', async () => {
    disk.add('/cell/页/a-报')
    expect(placed(await linksPerRow(['│ /cell/页/a- │', '│ 报          │']))).toEqual([['/cell/页/a-报@3-13'], ['/cell/页/a-报@3-4']])
  })
})
