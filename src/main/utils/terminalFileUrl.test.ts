// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { resolveTerminalFileUrl } from './terminalFileUrl'

const MAC = { hostname: 'My-Mac.local', platform: 'darwin' } as const
const WINDOWS = { hostname: 'DESKTOP-1', platform: 'win32' } as const

/** The address read with only these files on the disk. */
const read = (url: string, host: Parameters<typeof resolveTerminalFileUrl>[1], ...files: string[]) =>
  resolveTerminalFileUrl(url, host, async (path) => files.includes(path))

describe('resolveTerminalFileUrl', () => {
  it.each([
    ['file:///p/a.md', { path: '/p/a.md' }],
    ['file://localhost/p/a.md', { path: '/p/a.md' }],
    // What `ls --hyperlink` prints, letter case aside
    ['file://my-mac.local/p/a%20b%281%29.md', { path: '/p/a b(1).md' }],
    ['file:///p/za%C5%BC%C3%B3%C5%82%C4%87.md', { path: '/p/zażółć.md' }],
    ['file:///p/a.ts#L12-L20', { path: '/p/a.ts', line: 12 }],
    ['file:///p/a.ts:12#part', { path: '/p/a.ts', line: 12 }],
    ['file:///p/a.ts#L12', { path: '/p/a.ts', line: 12 }],
    ['file:///p/a.ts:12', { path: '/p/a.ts', line: 12 }],
    ['file:///p/a.ts:12:5', { path: '/p/a.ts', line: 12, column: 5 }],
    // A colon that belongs to the name is encoded
    ['file:///p/a%3A12', { path: '/p/a:12' }],
    ['file:///p/dir/', { path: '/p/dir/' }]
  ])('%s', async (url, expected) => {
    expect(await read(url, MAC)).toEqual(expected)
  })

  it('gives Windows paths on Windows', async () => {
    expect(await read('file:///C:/work/a%20b.md', WINDOWS)).toEqual({ path: 'C:\\work\\a b.md' })
    expect(await read('file://desktop-1/C:/work/a.ts:3', WINDOWS)).toEqual({ path: 'C:\\work\\a.ts', line: 3 })
  })

  it.each([
    ['file://server/share/a.md', MAC],
    ['file://server/share/a.md', WINDOWS],
    ['file://my-mac.local.evil.test/a.md', MAC]
  ])('refuses another computer: %s', async (url, host) => {
    expect(await read(url, host)).toEqual({ refused: 'host' })
  })

  it.each([
    ['https://a.test/a.md', MAC],
    ['no address', MAC],
    ['file:///p/%zz.md', MAC],
    ['file:///p/a%2Fb.md', MAC],
    // No drive, and a share hidden in the path
    ['file:///work/a.md', WINDOWS],
    ['file:////server/share/a.md', WINDOWS]
  ])('refuses what names no local file: %s', async (url, host) => {
    expect(await read(url, host)).toEqual({ refused: 'invalid' })
  })

  it('takes a name that really ends in a number as it is', async () => {
    expect(await read('file:///p/notes:12', MAC, '/p/notes:12')).toEqual({ path: '/p/notes:12' })
    expect(await read('file:///p/notes:12#L3', MAC, '/p/notes:12')).toEqual({ path: '/p/notes:12', line: 3 })
  })

  it('asks the disk only for that, and never on Windows, where a name has no colon', async () => {
    const isFile = vi.fn(async () => true)
    await resolveTerminalFileUrl('file:///p/a.md', MAC, isFile)
    await expect(resolveTerminalFileUrl('file:///C:/work/a.ts:3', WINDOWS, isFile)).resolves.toEqual({ path: 'C:\\work\\a.ts', line: 3 })
    expect(isFile).not.toHaveBeenCalled()
  })
})
