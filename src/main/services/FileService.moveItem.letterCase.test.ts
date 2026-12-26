// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Replace on a disk that tells `Docs` from `docs` (G-18).
 *
 * Most macOS and Windows disks ignore letter case, so the disk's strictness is
 * added here: a path whose last part is not in the listing of its folder,
 * letter for letter, is missing. Everything else is the real file system, so
 * these tests mean the same on every machine.
 */
import type * as FsPromises from 'fs/promises'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileService } from './FileService'

vi.mock('fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>()
  const strict = <A extends unknown[], R>(name: string, call: (path: string, ...rest: A) => Promise<R>) =>
    async (path: string, ...rest: A): Promise<R> => {
      const parent = dirname(path)
      if (parent !== path && !(await real.readdir(parent)).includes(basename(path))) {
        throw Object.assign(new Error(`ENOENT: no such file or directory, ${name} '${path}'`), { code: 'ENOENT' })
      }
      return call(path, ...rest)
    }
  const mocked = { ...real, stat: strict('stat', real.stat), lstat: strict('lstat', real.lstat), rm: strict('rm', real.rm) }
  return { ...mocked, default: mocked }
})

describe('FileService.moveItem – Replace of a name in other letter case', () => {
  let root: string
  let service: FileService

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'erfana-move-case-'))
    service = new FileService()
    service.setProjectPath(root)
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('replaces the folder that is there, and the new one keeps its own name', async () => {
    await mkdir(join(root, 'Docs'))
    await writeFile(join(root, 'Docs', 'old.md'), 'old')
    await mkdir(join(root, 'in', 'docs'), { recursive: true })
    await writeFile(join(root, 'in', 'docs', 'new.md'), 'new')

    const moved = await service.moveItem(join(root, 'in', 'docs'), root, undefined, true)

    expect(moved.path).toBe(join(root, 'docs'))
    expect((await readdir(root)).sort()).toEqual(['docs', 'in'])
    expect(await readdir(moved.path)).toEqual(['new.md'])
    expect(await readdir(join(root, 'in'))).toEqual([])
  })

  it('replaces a file the same way', async () => {
    await writeFile(join(root, 'README.md'), 'old')
    await mkdir(join(root, 'in'))
    await writeFile(join(root, 'in', 'readme.md'), 'new')

    await service.moveItem(join(root, 'in', 'readme.md'), root, undefined, true)

    expect((await readdir(root)).sort()).toEqual(['in', 'readme.md'])
    expect(await readFile(join(root, 'readme.md'), 'utf-8')).toBe('new')
  })

  it('refuses when the folder in the way holds the moved one, and shows no path', async () => {
    const inner = join(root, 'Docs', 'docs')
    await mkdir(inner, { recursive: true })
    await writeFile(join(inner, 'keep.md'), 'keep')

    await expect(service.moveItem(inner, root, undefined, true)).rejects.toThrow(
      /^Cannot replace "Docs" because it contains the item you are moving$/
    )
    expect(await readFile(join(inner, 'keep.md'), 'utf-8')).toBe('keep')
  })

  it('never deletes the moved item when it is itself the item in the way', async () => {
    const file = join(root, 'Case.md')
    await writeFile(file, 'keep')

    await expect(service.moveItem(file, root, 'case.md', true)).rejects.toThrow(/^Cannot replace "Case.md"/)
    expect(await readdir(root)).toEqual(['Case.md'])
    expect(await readFile(file, 'utf-8')).toBe('keep')
  })
})
