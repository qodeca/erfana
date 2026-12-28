// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Renaming on a real folder: a taken name is refused, a change of letter case alone is not (DT-019). */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileService } from './FileService'

describe('FileService.rename', () => {
  let root: string
  let service: FileService

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'erfana-rename-'))
    service = new FileService()
    service.setProjectPath(root)
    await writeFile(join(root, 'note.md'), 'note')
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('refuses a name that another file has, and both files stay', async () => {
    await writeFile(join(root, 'other.md'), 'other')

    await expect(service.rename(join(root, 'note.md'), 'other.md')).rejects.toThrow('"other.md" already exists')

    expect(await readFile(join(root, 'note.md'), 'utf8')).toBe('note')
    expect(await readFile(join(root, 'other.md'), 'utf8')).toBe('other')
  })

  it('changes only the letter case of a name', async () => {
    expect(await service.rename(join(root, 'note.md'), 'Note.md')).toBe(join(root, 'Note.md'))

    expect(await readdir(root)).toEqual(['Note.md'])
    expect(await readFile(join(root, 'Note.md'), 'utf8')).toBe('note')
  })
})
