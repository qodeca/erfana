// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which "taken" name is the renamed item itself; the disk is a table, so every platform runs every case. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => ({ listed: [] as string[], inodes: {} as Record<string, bigint> }))

vi.mock('fs/promises', () => ({
  readdir: async () => disk.listed,
  lstat: async (entryPath: string) => ({ dev: 1n, ino: disk.inodes[entryPath.replaceAll('\\', '/')] })
}))

import { isOwnNameInOtherCase } from './letterCaseRename'

describe('isOwnNameInOtherCase', () => {
  beforeEach(() => {
    disk.listed = ['case.md']
    disk.inodes = { '/p/case.md': 7n, '/p/Case.md': 7n }
  })

  it('is the item itself when the disk ignores letter case', async () => {
    await expect(isOwnNameInOtherCase('/p/case.md', '/p/Case.md')).resolves.toBe(true)
  })

  it('is another item when the folder lists both names, even two hard links to one file', async () => {
    disk.listed = ['case.md', 'Case.md']
    await expect(isOwnNameInOtherCase('/p/case.md', '/p/Case.md')).resolves.toBe(false)
  })

  it('is another item when the two names lead to two files', async () => {
    disk.inodes['/p/Case.md'] = 8n
    await expect(isOwnNameInOtherCase('/p/case.md', '/p/Case.md')).resolves.toBe(false)
  })

  it('is another item when the names differ in more than letter case, even for one file', async () => {
    disk.inodes['/p/other.md'] = 7n
    await expect(isOwnNameInOtherCase('/p/case.md', '/p/other.md')).resolves.toBe(false)
  })

  it('takes the two spellings of an accented letter as one name', async () => {
    const composed = '/p/caf\u00e9.md'
    const decomposed = '/p/CAFe\u0301.md'
    disk.listed = ['caf\u00e9.md']
    disk.inodes = { [composed]: 7n, [decomposed]: 7n }
    await expect(isOwnNameInOtherCase(composed, decomposed)).resolves.toBe(true)
  })
})
