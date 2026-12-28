// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Replacing a project file with a copy from outside, on a real folder: the old file is never lost. */
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { replaceWithCopy } from './replaceWithCopy'

describe('replaceWithCopy', () => {
  let base: string
  let folder: string
  let trashFolder: string
  let sourcePath: string
  let targetPath: string
  const recheck = async (): Promise<void> => {}
  const trash = vi.fn(async (entryPath: string) => rename(entryPath, join(trashFolder, 'old.md')))

  beforeEach(async () => {
    trash.mockClear()
    base = await mkdtemp(join(tmpdir(), 'erfana-replace-copy-'))
    folder = join(base, 'project')
    trashFolder = join(base, 'trash')
    await mkdir(folder)
    await mkdir(trashFolder)
    sourcePath = join(base, 'outside.md')
    targetPath = join(folder, 'note.md')
    await writeFile(sourcePath, 'new')
    await writeFile(targetPath, 'old')
  })
  afterEach(() => rm(base, { recursive: true, force: true }))

  it('puts the old file in the trash and the copy in its place', async () => {
    await replaceWithCopy({ sourcePath, targetPath, trash, recheck })

    expect(await readFile(join(trashFolder, 'old.md'), 'utf8')).toBe('old')
    expect(await readFile(targetPath, 'utf8')).toBe('new')
    expect(await readFile(sourcePath, 'utf8')).toBe('new')
    expect(await readdir(folder)).toEqual(['note.md'])
  })

  it.each([
    ['the copy fails', { sourcePath: '/no/such/file.md' }],
    ['the folder changed meanwhile', { recheck: () => Promise.reject(new Error('changed')) }]
  ])('leaves the old file alone when %s', async (_why, change) => {
    await expect(replaceWithCopy({ sourcePath, targetPath, trash, recheck, ...change })).rejects.toThrow()

    expect(await readFile(targetPath, 'utf8')).toBe('old')
    expect(await readdir(folder)).toEqual(['note.md'])
    expect(trash).not.toHaveBeenCalled()
  })

  it('leaves the old file alone when the trash refuses', async () => {
    const refusing = vi.fn(() => Promise.reject(new Error('no trash')))
    await expect(replaceWithCopy({ sourcePath, targetPath, trash: refusing, recheck })).rejects.toThrow(/cannot go to the/)

    expect(refusing).toHaveBeenCalledExactlyOnceWith(targetPath)
    expect(await readFile(targetPath, 'utf8')).toBe('old')
    expect(await readdir(folder)).toEqual(['note.md'])
  })

  it('never writes over a file that took the name meanwhile, and says where the old one is', async () => {
    const racing = async (entryPath: string): Promise<void> => {
      await trash(entryPath)
      await writeFile(entryPath, 'saved by another program')
    }
    await expect(replaceWithCopy({ sourcePath, targetPath, trash: racing, recheck })).rejects.toThrow(
      /the original stays where it was.*is in the (Trash|Recycle Bin)/
    )

    expect(await readFile(targetPath, 'utf8')).toBe('saved by another program')
    expect(await readFile(join(trashFolder, 'old.md'), 'utf8')).toBe('old')
    expect(await readdir(folder)).toEqual(['note.md'])
  })
})
