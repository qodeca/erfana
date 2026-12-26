// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `moveItem` when the file system says no: a Replace keeps the old item, and a
 * move to another disk (copy, then delete) leaves no half-made copy.
 *
 * Split from `FileService.moveItem.test.ts` because the `fs/promises` mock
 * hoists to module scope. The calls are real; `root/disk2` stands for a second
 * disk, and a test can make the calls on one path fail.
 */
import { rmSync, writeFileSync } from 'fs'
import type * as FsPromises from 'fs/promises'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, sep } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileService } from './FileService'
import { REPLACED_NAME_PREFIX } from './file/replaceEntry'

type Call = 'rename' | 'cp' | 'copyFile' | 'rm'
const { fail, made } = vi.hoisted(() => ({
  /** The code a call fails with, or null to run it. */
  fail: { code: (_call: string, _from: string, _to?: string): string | null => null },
  /** Every call that copies: proof that the copy path ran. */
  made: [] as string[]
}))

vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>()
  const onDisk2 = (path: string): boolean => /[\\/]disk2[\\/]/.test(path)
  const check = (call: Call, from: string, to?: string): void => {
    const crossing = call === 'rename' && to !== undefined && onDisk2(from) !== onDisk2(to)
    const code = fail.code(call, from, to) ?? (crossing ? 'EXDEV' : null)
    if (code) throw Object.assign(new Error(`${code}: failed, ${call} '${from}'${to ? ` -> '${to}'` : ''}`), { code })
  }
  const mocked = {
    ...real,
    rename: async (from: string, to: string) => {
      check('rename', from, to)
      return real.rename(from, to)
    },
    // A copy that fails has already written something
    copyFile: async (from: string, to: string, mode?: number) => {
      made.push('copyFile')
      await real.copyFile(from, to, mode)
      check('copyFile', from, to)
    },
    cp: async (from: string, to: string, options: object) => {
      made.push('cp')
      await real.cp(from, to, options)
      check('cp', from, to)
    },
    rm: async (path: string, options?: object) => {
      check('rm', path)
      return real.rm(path, options)
    }
  }
  return { ...mocked, default: mocked }
})

vi.mock('./LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
import { logger } from './LoggingService'

describe('FileService.moveItem – when the file system refuses', () => {
  let root: string
  let service: FileService

  beforeEach(async () => {
    vi.clearAllMocks()
    fail.code = () => null
    made.length = 0
    root = await mkdtemp(join(tmpdir(), 'erfana-move-fail-'))
    service = new FileService()
    service.setProjectPath(root)
    await mkdir(join(root, 'in'))
    await mkdir(join(root, 'disk2'))
  })
  afterEach(async () => {
    fail.code = () => null
    await rm(root, { recursive: true, force: true })
  })

  const put = (path: string, text: string): Promise<void> => writeFile(join(root, path), text)
  const read = (path: string): Promise<string> => readFile(join(root, path), 'utf-8')
  const at = (path: string): string => join(root, path)
  const isHidden = (path: string): boolean => path.includes(REPLACED_NAME_PREFIX)
  const message = (action: Promise<unknown>): Promise<string> => action.then(() => 'it worked', (error: Error) => error.message)

  describe('Replace', () => {
    beforeEach(async () => {
      await put('in/a.md', 'new')
      await put('a.md', 'old')
    })
    const replace = (): Promise<unknown> => service.moveItem(at('in/a.md'), root, undefined, true)

    it.each(['EPERM', 'EIO'])('keeps the old item when the move fails with %s, and says why', async (code) => {
      fail.code = (call, from) => (call === 'rename' && from === at('in/a.md') ? code : null)

      expect(await message(replace())).toContain(code)

      expect(await read('a.md')).toBe('old')
      expect(await read('in/a.md')).toBe('new')
      expect((await readdir(root)).sort()).toEqual(['a.md', 'disk2', 'in'])
    })

    it('keeps an old folder with everything in it', async () => {
      await mkdir(at('in/pack'))
      await mkdir(at('pack'))
      await put('pack/old.md', 'old')
      fail.code = (call, from) => (call === 'rename' && from === at('in/pack') ? 'EIO' : null)

      expect(await message(service.moveItem(at('in/pack'), root, undefined, true))).toContain('EIO')

      expect(await read('pack/old.md')).toBe('old')
    })

    it('changes nothing when the old item cannot be renamed, and shows no path', async () => {
      fail.code = (call, from) => (call === 'rename' && from === at('a.md') ? 'EBUSY' : null)

      expect(await message(replace())).toBe('Failed to replace existing item: EBUSY')

      expect([await read('a.md'), await read('in/a.md')]).toEqual(['old', 'new'])
    })

    it('says where the old item is when it cannot get its name back, by name only', async () => {
      fail.code = (call, from) => (call === 'rename' && (from === at('in/a.md') || isHidden(from)) ? 'EIO' : null)

      const text = await message(replace())

      const hidden = (await readdir(root)).find((name) => name.startsWith(REPLACED_NAME_PREFIX))!
      expect(await read(hidden)).toBe('old')
      expect(text).toContain(hidden)
      expect(text).toContain('The move failed (EIO), and the old "a.md"')
      expect(text).not.toContain(root)
      expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toMatch(/a\.md|erfana-move-fail-/)
    })

    it('never puts the old item back over a file that took its name meanwhile', async () => {
      fail.code = (call, from) => {
        if (call !== 'rename' || from !== at('in/a.md')) return null
        writeFileSync(at('a.md'), 'from another program')
        return 'EIO'
      }

      const text = await message(replace())

      const hidden = (await readdir(root)).find((name) => name.startsWith(REPLACED_NAME_PREFIX))!
      expect(text).toContain(hidden)
      expect([await read('a.md'), await read(hidden)]).toEqual(['from another program', 'old'])
    })

    it('is done when only the delete of the old item fails, and the tree does not show the leftover', async () => {
      fail.code = (call, path) => (call === 'rm' && isHidden(path) ? 'EBUSY' : null)

      await replace()

      expect(await read('a.md')).toBe('new')
      expect((await readdir(root)).some(isHidden)).toBe(true)
      expect(JSON.stringify(await service.readDirectory(root))).not.toContain(REPLACED_NAME_PREFIX)
      expect((await service.findByName(root, 'a.md')).paths).toEqual([at('a.md')])
    })

    it('keeps the old item when a copy from another disk stops halfway', async () => {
      await put('disk2/a.md', 'new')
      fail.code = (call) => (call === 'copyFile' ? 'ENOSPC' : null)

      expect(await message(service.moveItem(at('disk2/a.md'), root, undefined, true))).toContain('ENOSPC')

      expect([await read('a.md'), await read('disk2/a.md')]).toEqual(['old', 'new'])
    })
  })

  describe('to another disk (EXDEV)', () => {
    beforeEach(async () => {
      await put('a.md', 'text')
      await mkdir(at('pack/sub'), { recursive: true })
      await put('pack/sub/b.md', 'deep')
      await mkdir(at('disk2/to'))
    })

    it('copies a file, then deletes the original', async () => {
      const moved = await service.moveItem(at('a.md'), at('disk2/to'))
      expect(moved.path).toBe([root, 'disk2', 'to', 'a.md'].join(sep))
      expect(made).toEqual(['copyFile'])
      expect(await read('disk2/to/a.md')).toBe('text')
      expect(await readdir(root)).not.toContain('a.md')
    })

    it('copies a folder with everything in it, then deletes the original', async () => {
      await service.moveItem(at('pack'), at('disk2/to'))
      expect(made).toEqual(['cp'])
      expect(await read('disk2/to/pack/sub/b.md')).toBe('deep')
      expect(await readdir(root)).not.toContain('pack')
    })

    it.each([
      ['file', 'a.md', 'copyFile'],
      ['folder', 'pack', 'cp']
    ])('a copy of a %s that fails leaves the original and no half-made copy', async (_kind, name, copy) => {
      fail.code = (call) => (call === copy ? 'ENOSPC' : null)
      expect(await message(service.moveItem(at(name), at('disk2/to')))).toContain('ENOSPC')
      expect(made).toEqual([copy])
      expect(await readdir(at('disk2/to'))).toEqual([])
      expect(await readdir(root)).toContain(name)
    })

    it.each(['a.md', 'pack'])('an original that cannot be deleted (%s) stays, and the copy is removed', async (name) => {
      fail.code = (call, path) => (call === 'rm' && path === at(name) ? 'EBUSY' : null)
      expect(await message(service.moveItem(at(name), at('disk2/to')))).toBe(
        'Move failed: Could not delete source file. Operation rolled back.'
      )
      expect(await readdir(at('disk2/to'))).toEqual([])
      expect(await readdir(root)).toContain(name)
    })

    it('a delete that stops halfway gives the original back what it lost, from the copy', async () => {
      await put('pack/c.md', 'still there')
      fail.code = (call, path) => {
        if (call !== 'rm' || path !== at('pack')) return null
        rmSync(at('pack/sub'), { recursive: true })
        return 'EBUSY'
      }
      expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toContain('Operation rolled back')
      expect([await read('pack/sub/b.md'), await read('pack/c.md')]).toEqual(['deep', 'still there'])
      expect(await readdir(at('disk2/to'))).toEqual([])
    })

    it('keeps the complete copy when the original cannot get back what it lost, and says so by name', async () => {
      fail.code = (call, path) => {
        if (call === 'cp') return path === at('pack') ? null : 'EACCES'
        if (call !== 'rm' || path !== at('pack')) return null
        rmSync(at('pack/sub'), { recursive: true })
        return 'EBUSY'
      }
      const text = await message(service.moveItem(at('pack'), at('disk2/to')))
      expect(text).toContain('The complete copy of "pack" is in the new folder')
      expect(text).not.toContain(root)
      expect(await read('disk2/to/pack/sub/b.md')).toBe('deep')
    })
  })
})
