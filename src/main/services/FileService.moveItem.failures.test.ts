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
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'fs'
import type * as FsPromises from 'fs/promises'
import { mkdir, mkdtemp, readdir, readFile, readlink, rm, stat, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, sep } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileService } from './FileService'
import { isProbeName } from './file/entryProbe'
import { isTemporaryName } from './file/hiddenName'
import { COPY_NAME_PREFIX } from './file/moveEntry'
import { REPLACED_NAME_PREFIX } from './file/replaceEntry'

type Call = 'rename' | 'link' | 'cp' | 'copyFile' | 'rm' | 'rmdir' | 'unlink'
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
    link: async (from: string, to: string) => {
      check('link', from, to)
      return real.link(from, to)
    },
    unlink: async (path: string) => {
      check('unlink', path)
      return real.unlink(path)
    },
    rmdir: async (path: string) => {
      check('rmdir', path)
      return real.rmdir(path)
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

      expect(await message(replace())).toBe(
        'Could not replace "a.md": it is in use or protected (EBUSY). Close programs that use it, then try again.'
      )

      expect([await read('a.md'), await read('in/a.md')]).toEqual(['old', 'new'])
    })

    it('does not blame another program for an error of another kind', async () => {
      fail.code = (call, from) => (call === 'rename' && from === at('a.md') ? 'EIO' : null)

      expect(await message(replace())).toBe('Could not replace "a.md" (EIO).')
    })

    it('says where the old item is when it cannot get its name back, by name only', async () => {
      fail.code = (call, from) => (call === 'rename' && (from === at('in/a.md') || isHidden(from)) ? 'EIO' : null)

      const text = await message(replace())

      const hidden = (await readdir(root)).find((name) => name.startsWith(REPLACED_NAME_PREFIX))!
      expect(await read(hidden)).toBe('old')
      expect(text).toContain(hidden)
      expect(text).toContain('The move failed (EIO), and the old "a.md"')
      expect(text).toContain('rename it back in Finder, Explorer or your file manager, with hidden files shown.')
      expect(JSON.stringify(await service.readDirectory(root))).toContain(hidden)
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

    it('is done when only the delete of the old item fails, and the tree shows the leftover, so that the user can delete it', async () => {
      fail.code = (call, path) => (call === 'rm' && isHidden(path) ? 'EBUSY' : null)

      await replace()

      expect(await read('a.md')).toBe('new')
      expect((await readdir(root)).some(isHidden)).toBe(true)
      expect(JSON.stringify(await service.readDirectory(root))).toContain(REPLACED_NAME_PREFIX)
      expect((await service.findByName(root, 'a.md')).paths).toEqual([at('a.md')])
    })

    it('shows an old item that a crash left under its hidden name, so that the user can find it', async () => {
      await put(`${REPLACED_NAME_PREFIX}1b4e28ba-2fa1-11d2-883f-0016d3cca427`, 'old')

      expect(JSON.stringify(await service.readDirectory(root))).toContain(REPLACED_NAME_PREFIX)
    })

    it('says where the old item is when another program takes the name during a copy from another disk', async () => {
      await put('disk2/a.md', 'new')
      fail.code = (call) => {
        if (call === 'copyFile') writeFileSync(at('a.md'), 'from another program')
        return null
      }

      const text = await message(service.moveItem(at('disk2/a.md'), root, undefined, true))

      const hidden = (await readdir(root)).find((name) => name.startsWith(REPLACED_NAME_PREFIX))!
      expect(text).toContain(hidden)
      // The renderer shortens every message with these words, and the hidden name would be lost
      expect(text).not.toContain('already exists')
      expect([await read('a.md'), await read(hidden), await read('disk2/a.md')]).toEqual(['from another program', 'old', 'new'])
    })

    it('names both items when the full copy from another disk keeps the name of the old one', async () => {
      await mkdir(at('pack'))
      await put('pack/old.md', 'old')
      await mkdir(at('disk2/pack'))
      await put('disk2/pack/new.md', 'new')
      fail.code = (call, path) => (call === 'rmdir' && path === at('disk2/pack') ? 'EBUSY' : null)

      const text = await message(service.moveItem(at('disk2/pack'), root, undefined, true))

      const hidden = (await readdir(root)).find((name) => name.startsWith(REPLACED_NAME_PREFIX))!
      expect(text).toContain('A full copy is in the new folder')
      expect(text).toContain(`"${hidden}"`)
      expect(text).toContain('another item has its name now')
      expect(text).not.toContain('rename it back')
      expect([await read('pack/new.md'), await read(`${hidden}/old.md`)]).toEqual(['new', 'old'])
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

    /** The delete of one entry of the original fails, after what other programs did. */
    const refuseDelete = (path: string, meanwhile?: () => void) => {
      fail.code = (call, entry) => {
        if ((call !== 'unlink' && call !== 'rmdir') || entry !== at(path)) return null
        meanwhile?.()
        return 'EBUSY'
      }
    }

    it.each([
      ['a.md', 'a.md'],
      ['pack', 'pack/sub/b.md']
    ])('an original that cannot be deleted (%s) stays, and the copy is removed', async (name, first) => {
      refuseDelete(first)
      expect(await message(service.moveItem(at(name), at('disk2/to')))).toBe(
        'Move failed: Could not delete source item. Operation rolled back.'
      )
      expect(await readdir(at('disk2/to'))).toEqual([])
      expect([await read('a.md'), await read('pack/sub/b.md')]).toEqual(['text', 'deep'])
    })

    it('a delete that stops halfway keeps the full copy, and says so by name', async () => {
      refuseDelete('pack')
      const text = await message(service.moveItem(at('pack'), at('disk2/to')))
      expect(text).toBe(
        'Could not finish moving "pack". A full copy is in the new folder. ' +
          'The original may miss files or hold newer changes, so compare the two before you delete one.'
      )
      expect([await read('disk2/to/pack/sub/b.md'), await readdir(at('pack'))]).toEqual(['deep', []])
    })

    it('stops at the first entry that cannot be deleted', async () => {
      const asked: string[] = []
      fail.code = (call, path) => {
        if ((call !== 'unlink' && call !== 'rmdir') || path.includes('disk2')) return null
        asked.push(path)
        return 'EBUSY'
      }
      await message(service.moveItem(at('pack'), at('disk2/to')))
      expect(asked).toEqual([at('pack/sub/b.md')])
    })

    describe('and another program works in the original', () => {
      it.each([
        ['makes a new file', 'pack/new.md'],
        ['changes a file', 'pack/sub/b.md']
      ])('moves nothing when it %s during the copy', async (_what, file) => {
        fail.code = (call) => {
          if (call === 'cp') writeFileSync(at(file), 'saved meanwhile')
          return null
        }
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toBe(
          '"pack" changed while Erfana copied it, so it was not moved. Try again.'
        )
        expect([await read(file), await readdir(at('disk2/to'))]).toEqual(['saved meanwhile', []])
      })

      it.each([
        ['makes a new file', 'pack/new.md'],
        ['makes a deleted file again', 'pack/sub/b.md']
      ])('deletes nothing of it when it %s during the delete', async (_what, file) => {
        fail.code = (call, path) => {
          if (call === 'rmdir' && path === at('pack/sub')) writeFileSync(at(file), 'theirs, and new')
          return null
        }
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toContain('A full copy is in the new folder')
        expect([await read(file), await read('disk2/to/pack/sub/b.md')]).toEqual(['theirs, and new', 'deep'])
      })
    })

    describe('and another program works at the target', () => {
      const theirs = (): string => at('disk2/to/pack')
      /** Another program makes the target folder while the copy runs. */
      const appearDuring = (copy: string, code: string | null, file = 'sub/b.md') => (call: string): string | null => {
        if (call !== copy || existsSync(theirs())) return null
        mkdirSync(file ? join(theirs(), 'sub') : theirs(), { recursive: true })
        if (file) writeFileSync(join(theirs(), file), 'theirs')
        return code
      }

      it('a folder that appears during a copy that fails keeps its files', async () => {
        fail.code = appearDuring('cp', 'ENOSPC')
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toContain('ENOSPC')
        expect([await read('disk2/to/pack/sub/b.md'), await read('pack/sub/b.md')]).toEqual(['theirs', 'deep'])
        expect(await readdir(at('disk2/to'))).toEqual(['pack'])
      })

      it.each([
        ['with files', 'sub/b.md'],
        ['that is empty', '']
      ])('a folder %s that appears during a copy that works refuses the move', async (_what, file) => {
        fail.code = appearDuring('cp', null, file)
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toBe(
          'An item named "pack" already exists in the target location'
        )
        expect(await readdir(theirs())).toEqual(file ? ['sub'] : [])
        if (file) expect(await read('disk2/to/pack/sub/b.md')).toBe('theirs')
        expect(await read('pack/sub/b.md')).toBe('deep')
        expect(await readdir(at('disk2/to'))).toEqual(['pack'])
      })

      it.each([
        ['with', null],
        ['without', 'ENOTSUP']
      ])('a file that appears during the copy is not overwritten, on a disk %s hard links', async (_how, linkCode) => {
        fail.code = (call) => {
          if (call === 'copyFile') writeFileSync(at('disk2/to/a.md'), 'theirs')
          return call === 'link' ? linkCode : null
        }
        expect(await message(service.moveItem(at('a.md'), at('disk2/to')))).toContain('already exists')
        expect([await read('disk2/to/a.md'), await read('a.md')]).toEqual(['theirs', 'text'])
        expect(await readdir(at('disk2/to'))).toEqual(['a.md'])
      })

      it('moves a file to a disk without hard links', async () => {
        fail.code = (call) => (call === 'link' ? 'ENOTSUP' : null)
        await service.moveItem(at('a.md'), at('disk2/to'))
        expect([await read('disk2/to/a.md'), await readdir(at('disk2/to'))]).toEqual(['text', ['a.md']])
      })

      it('undoing the move leaves a file that others changed without changing its size', async () => {
        refuseDelete('pack/sub/b.md', () => {
          writeFileSync(at('disk2/to/pack/sub/b.md'), 'flat')
          utimesSync(at('disk2/to/pack/sub/b.md'), 1000, 1000)
        })
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toContain('a copy may remain')
        expect(await read('disk2/to/pack/sub/b.md')).toBe('flat')
      })

      it('a file that got its name is moved, also when its hidden name cannot be removed', async () => {
        fail.code = (call, path) => (call === 'rm' && path.includes(COPY_NAME_PREFIX) ? 'EBUSY' : null)
        await service.moveItem(at('a.md'), at('disk2/to'))
        expect(await read('disk2/to/a.md')).toBe('text')
        expect(await readdir(root)).not.toContain('a.md')
        // Left on the disk, so the tree shows it: the user can delete it
        expect(JSON.stringify(await service.readDirectory(at('disk2/to')))).toContain(COPY_NAME_PREFIX)
      })

      it('undoing the move leaves files that others added to the copy or changed in it, and says that a copy may remain', async () => {
        refuseDelete('pack/sub/b.md', () => {
          writeFileSync(at('disk2/to/pack/added.md'), 'theirs')
          writeFileSync(at('disk2/to/pack/sub/b.md'), 'changed by them')
        })
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toBe(
          'Could not move "pack". The original is unchanged, but a copy may remain in the new folder.'
        )
        expect([await read('disk2/to/pack/added.md'), await read('disk2/to/pack/sub/b.md')]).toEqual(['theirs', 'changed by them'])
        expect([await read('pack/sub/b.md'), await readdir(at('pack'))]).toEqual(['deep', ['sub']])
      })

      it.skipIf(process.platform === 'win32')('undoing the move deletes nothing behind a link that took the place of a folder', async () => {
        refuseDelete('pack/sub/b.md', () => {
          renameSync(at('disk2/to/pack/sub'), at('in/sub'))
          symlinkSync(at('in/sub'), at('disk2/to/pack/sub'))
        })
        expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toContain('a copy may remain')
        expect(await read('in/sub/b.md')).toBe('deep')
      })
    })

    it('a copy that cannot be removed either is said so, and no name or path reaches the log', async () => {
      fail.code = (call, path) => {
        if (call !== 'unlink') return null
        return path === at('pack/sub/b.md') ? 'EBUSY' : 'EACCES'
      }
      expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toBe(
        'Could not move "pack". The original is unchanged, but a copy may remain in the new folder.'
      )
      expect([await read('pack/sub/b.md'), await read('disk2/to/pack/sub/b.md')]).toEqual(['deep', 'deep'])
      const logged: unknown[][] = [logger.error, logger.warn, logger.info].flatMap((log): unknown[][] => vi.mocked(log).mock.calls)
      const text = logged.flat().map((value) => (value instanceof Error ? value.stack : JSON.stringify(value))).join('\n')
      expect(text).toContain('EACCES')
      expect(text).not.toMatch(/pack|b\.md|erfana-move-fail-/)
    })

    it('moves nothing when the other disk sees two names as one, so that the copy misses a file', async () => {
      await put('pack/sub/B.txt', 'one')
      fail.code = (call, _from, to) => {
        // What a disk that ignores letter case leaves of `B.txt` and `b.txt`
        if (call === 'cp') rmSync(join(to!, 'sub/B.txt'))
        return null
      }
      expect(await message(service.moveItem(at('pack'), at('disk2/to')))).toBe(
        'The other disk cannot hold everything in "pack", for example two names that differ only in letter case. Nothing was moved.'
      )
      expect([await read('pack/sub/B.txt'), await read('pack/sub/b.md'), await readdir(at('disk2/to'))]).toEqual(['one', 'deep', []])
    })

    it('moves a name that the other disk writes in another form of the same letters', async () => {
      await put('pack/zo\u00eb.md', 'text')
      fail.code = (call, _from, to) => {
        if (call === 'cp') renameSync(join(to!, 'zo\u00eb.md'), join(to!, 'zoe\u0308.md'))
        return null
      }
      await service.moveItem(at('pack'), at('disk2/to'))
      expect(await readdir(root)).not.toContain('pack')
      expect((await readdir(at('disk2/to/pack'))).length).toBe(2)
    })

    it('works under a hidden name that the watcher drops, and the tree too while it is in use', async () => {
      let seen: string[] = []
      let hiddenThen = false
      fail.code = (call) => {
        if (call === 'cp') {
          seen = readdirSync(at('disk2/to'))
          hiddenThen = isTemporaryName(seen[0])
        }
        return null
      }
      await service.moveItem(at('pack'), at('disk2/to'))
      expect(seen).toEqual([expect.stringMatching(/^\.erfana-check-copy-[0-9a-f-]{36}$/)])
      expect([isProbeName(seen[0]), hiddenThen, isTemporaryName(seen[0])]).toEqual([true, true, false])
    })

    it.skipIf(process.platform === 'win32')('keeps the links in a folder as they are', async () => {
      await symlink('sub/b.md', at('pack/link.md'))
      await symlink(at('in'), at('pack/abs'))
      await service.moveItem(at('pack'), at('disk2/to'))
      expect(await Promise.all([readlink(at('disk2/to/pack/link.md')), readlink(at('disk2/to/pack/abs'))])).toEqual(['sub/b.md', at('in')])
      expect((await stat(at('disk2/to/pack/link.md'))).isFile()).toBe(true)
    })
  })
})
