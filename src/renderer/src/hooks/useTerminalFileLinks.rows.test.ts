// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The rows as a program prints them, and the links they get: paths of any
 * spelling, whole or broken over rows, and only for a file that exists.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { ILink, Terminal } from '@xterm/xterm'

const disk = vi.hoisted(() => new Set<string>())
vi.mock('../services/fileGateway', () => ({
  fileGateway: {
    validatePath: vi.fn(async ({ filePath }: { filePath: string }) =>
      disk.has(filePath) ? { exists: true, absolutePath: filePath } : { exists: false })
  }
}))
vi.mock('../services/terminalGateway', () => ({
  terminalGateway: { getInfo: vi.fn(async () => ({ success: true, info: { cwd: '/p' } })) }
}))
vi.mock('../services/projectGeneration', () => ({ getLastSeenProjectGeneration: () => 1 }))
vi.mock('../utils/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { useTerminalFileLinks } from './useTerminalFileLinks'

const onFileOpen = vi.fn()

/** The links xterm would get for each row of `rows`. */
async function linksPerRow(rows: string[]): Promise<ILink[][]> {
  const getLine = (i: number) => (i in rows ? { isWrapped: false, translateToString: () => rows[i] } : undefined)
  const terminal = {
    cols: 90,
    buffer: { active: { getLine } },
    registerLinkProvider: () => ({ dispose: () => undefined })
  } as unknown as Terminal
  const { result } = renderHook(() =>
    useTerminalFileLinks({ terminalRef: { current: terminal }, terminalId: 't', projectRoot: '/p', onFileOpen })
  )
  await waitFor(() => expect(result.current.linkProvider).not.toBeNull())
  return Promise.all(
    rows.map((_, i) => new Promise<ILink[]>((done) => result.current.linkProvider!.provideLinks(i + 1, (l) => done(l ?? []))))
  )
}
const texts = (links: ILink[][]): string[][] => links.map((row) => row.map((link) => link.text))

describe('file paths in the terminal', () => {
  beforeEach(() => {
    disk.clear()
    onFileOpen.mockClear()
  })

  it('links a list item broken after a hyphen, on both rows', async () => {
    const path = 'family/a-person/finance/2026-11-25-payment-demand/page-1.jpg'
    disk.add(`/p/${path}`)
    const links = await linksPerRow(['- family/a-person/finance/2026-11-25-payment-demand/page-', '  1.jpg', '', 'File name only'])
    expect(texts(links)).toEqual([[path], [path], [], []])
    expect(links[1][0].range).toEqual({ start: { x: 3, y: 1 }, end: { x: 7, y: 2 } })
    links[1][0].activate(new MouseEvent('click'), path)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith(`/p/${path}`, undefined, undefined))
  })

  it('links a broken path with the next line of text directly below it', async () => {
    disk.add('/t/a-long-folder/some-page-1.md')
    expect(texts(await linksPerRow(['  /t/a-long-folder/some-page-', '  1.md', 'user@computer life % ']))).toEqual([
      ['/t/a-long-folder/some-page-1.md'], ['/t/a-long-folder/some-page-1.md'], []
    ])
  })

  it('underlines a path to its last character and no further', async () => {
    disk.add('/p/log/a.md')
    const [[link]] = await linksPerRow(['see log/a.md now'])
    expect(link.range).toEqual({ start: { x: 5, y: 1 }, end: { x: 12, y: 1 } })
  })

  it('links a path broken over three rows', async () => {
    disk.add('/p/one/two/three/four.md')
    expect(texts(await linksPerRow(['see one/tw', '    o/three/fo', '    ur.md:12 there']))).toEqual(
      Array(3).fill([ 'one/two/three/four.md:12' ])
    )
  })

  it('links a name with spaces broken at a space', async () => {
    disk.add('/t/links/file with spaces.md')
    expect(texts(await linksPerRow(['- Spaces: /t/links/file with', '  spaces.md', '- Next one']))).toEqual([
      ['/t/links/file with spaces.md'], ['/t/links/file with spaces.md'], []
    ])
  })

  it.each(['~/.claude/CLAUDE.md', '/t/zażółć/gęś.md', '/t/file(1).md', '/t/no-extension', '~/.claude/docs/architecture.md:89'])(
    'links %s, outside the project too', async (path) => {
      disk.add(path.replace(':89', ''))
      expect(texts(await linksPerRow([`- ${path}`]))).toEqual([[path]])
    }
  )

  it('opens a path at its line', async () => {
    disk.add('/p/log/a.md')
    const [[link]] = await linksPerRow(['log/a.md:20:5'])
    link.activate(new MouseEvent('click'), link.text)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith('/p/log/a.md', 20, 5))
  })

  it.each([
    ['a path', 'log/notes:12', '/p/log/notes:12'],
    ['a bare name', 'a.md:12', '/p/a.md:12'],
    ['a file:// address', 'file:///p/log/notes:12', '/p/log/notes:12']
  ])('opens a file whose name really ends in a number: %s', async (_name, text, file) => {
    disk.add(file)
    disk.add(file.replace(':12', ''))
    const [[link]] = await linksPerRow([text])
    link.activate(new MouseEvent('click'), link.text)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith(file, undefined, undefined))
  })

  it.each([
    ['a part of the page', 'file:///p/report.html#summary', ['/p/report.html'], ['/p/report.html', undefined]],
    ['a query', 'file:///p/report.html?v=2', ['/p/report.html'], ['/p/report.html', undefined]],
    ['a query and a line', 'file:///p/a.ts?v=2#L7', ['/p/a.ts'], ['/p/a.ts', 7]],
    ['a # that belongs to the name', 'file:///p/c#/a.md', ['/p/c#/a.md', '/p/c'], ['/p/c#/a.md', undefined]],
    ['such a name with a line', 'file:///p/c#.md:3', ['/p/c#.md', '/p/c'], ['/p/c#.md', 3]]
  ])('opens a file:// address with %s, the whole of it a link', async (_name, text, files, [file, line]) => {
    files.forEach((path) => disk.add(path))
    const [[link]] = await linksPerRow([text])
    expect(link.text).toBe(text)
    link.activate(new MouseEvent('click'), link.text)
    await waitFor(() => expect(onFileOpen).toHaveBeenCalledWith(file, line, undefined))
  })

  it('keeps two whole paths on neighbouring rows apart', async () => {
    disk.add('/p/log/first.md')
    disk.add('/p/log/second.md')
    expect(texts(await linksPerRow(['log/first.md', 'log/second.md']))).toEqual([['log/first.md'], ['log/second.md']])
  })

  it('links a file:// address, in brackets too', async () => {
    disk.add('/p/log/README.md')
    expect(texts(await linksPerRow(['- guide (file:///p/log/README.md)', '- file:///p/log/README.md']))).toEqual([
      ['file:///p/log/README.md'],
      ['file:///p/log/README.md']
    ])
  })

  it('links nothing when the joined path is no file', async () => {
    expect(texts(await linksPerRow(['- none/such/page-', '  9.jpg']))).toEqual([[], []])
  })
})
