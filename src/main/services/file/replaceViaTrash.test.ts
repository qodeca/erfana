// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Replacing a project item through the trash (DT-017), on a real folder: neither item is ever lost. */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Rename = (from: string, to: string) => Promise<void>

/** Lets a test refuse single renames; `null` runs the real one. */
const disk = vi.hoisted(() => ({ refuse: (_from: string, _to: string): string | null => null }))

vi.mock('../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>()
  const rename: Rename = async (from, to) => {
    const code = disk.refuse(from, to)
    if (code !== null) throw Object.assign(new Error(code), { code })
    await actual.rename(from, to)
  }
  return { ...actual, rename }
})

import { EntryGoneError, EntryInUseError, ProbeRestoreError } from './entryProbe'
import { isTemporaryName } from './hiddenName'
import { INCOMING_NAME_PREFIX, replaceViaTrash } from './replaceViaTrash'

const isHidden = (entryPath: string): boolean => basename(entryPath).startsWith(INCOMING_NAME_PREFIX)

describe('replaceViaTrash', () => {
  let base: string
  let from: string
  let to: string
  let trashFolder: string

  beforeEach(async () => {
    disk.refuse = () => null
    base = await mkdtemp(join(tmpdir(), 'erfana-replace-trash-'))
    from = join(base, 'from')
    to = join(base, 'to')
    trashFolder = join(base, 'trash')
    for (const folder of [from, to, trashFolder]) await mkdir(folder)
    await writeFile(join(from, 'note.md'), 'new')
    await writeFile(join(to, 'note.md'), 'old')
  })
  afterEach(() => rm(base, { recursive: true, force: true }))

  const toTrash = vi.fn(async (entryPath: string): Promise<void> => {
    const { rename } = await vi.importActual<typeof import('fs/promises')>('fs/promises')
    await rename(entryPath, join(trashFolder, basename(entryPath)))
  })
  beforeEach(() => void toTrash.mockClear())

  const replace = (trash: (entryPath: string) => Promise<void> = toTrash, name = 'note.md', isDirectory = false): Promise<void> =>
    replaceViaTrash({ sourcePath: join(from, name), targetPath: join(to, name), existingPath: join(to, name), isDirectory, trash })

  /** Both items are where they were, and nothing hidden is left. */
  async function expectUntouched(): Promise<void> {
    expect(await readFile(join(from, 'note.md'), 'utf8')).toBe('new')
    expect(await readFile(join(to, 'note.md'), 'utf8')).toBe('old')
    expect(await readdir(from)).toEqual(['note.md'])
    expect(await readdir(to)).toEqual(['note.md'])
  }

  it('puts the old item in the trash under its own name and the new one in its place', async () => {
    await replace()

    expect(await readFile(join(trashFolder, 'note.md'), 'utf8')).toBe('old')
    expect(await readFile(join(to, 'note.md'), 'utf8')).toBe('new')
    expect(await readdir(to)).toEqual(['note.md'])
    expect(await readdir(from)).toEqual([])
  })

  it('replaces a whole folder', async () => {
    for (const [folder, text] of [[from, 'new'], [to, 'old']]) {
      await mkdir(join(folder, 'docs'))
      await writeFile(join(folder, 'docs', `${text}.md`), text)
    }
    await replace(toTrash, 'docs', true)

    expect(await readdir(join(to, 'docs'))).toEqual(['new.md'])
    expect(await readdir(join(trashFolder, 'docs'))).toEqual(['old.md'])
  })

  it('never touches the old item when the first move fails', async () => {
    disk.refuse = (_from, target) => (isHidden(target) ? 'EACCES' : null)

    await expect(replace()).rejects.toThrow('EACCES')

    expect(toTrash).not.toHaveBeenCalled()
    await expectUntouched()
  })

  it.each([
    ['is in use', new EntryInUseError(), /in use or protected/],
    ['cannot go there', new Error('no trash'), /cannot go to the (Trash|Recycle Bin)/]
  ])('sends the new item back when the trash says that the old one %s', async (_why, refusal, words) => {
    await expect(replace(() => Promise.reject(refusal))).rejects.toThrow(words)
    await expectUntouched()
  })

  it('passes on which hidden name the old item was left under', async () => {
    const stranded = new ProbeRestoreError('.erfana-check-x')
    await expect(replace(() => Promise.reject(stranded))).rejects.toBe(stranded)
    await expectUntouched()
  })

  it('takes the free name when the old item is gone meanwhile', async () => {
    await replace(async (entryPath) => {
      await rm(entryPath)
      throw new EntryGoneError()
    })
    expect(await readFile(join(to, 'note.md'), 'utf8')).toBe('new')
  })

  it('sends the new item back to another disk with a copy', async () => {
    // Between two disks every rename is refused; inside one folder it works
    disk.refuse = (source, target) => (dirname(source) === dirname(target) ? null : 'EXDEV')

    await expect(replace(() => Promise.reject(new Error('no trash')))).rejects.toThrow(/cannot go to/)
    await expectUntouched()
  })

  it('names the hidden item when the new one cannot go back, and the tree shows it', async () => {
    disk.refuse = (source) => (isHidden(source) ? 'EIO' : null)

    const refused = await replace(() => Promise.reject(new Error('no trash'))).catch((error: Error) => error.message)

    const hiddenName = (await readdir(to)).find((name) => name.startsWith(INCOMING_NAME_PREFIX))!
    expect(refused).toContain(`"${hiddenName}"`)
    expect(await readFile(join(to, hiddenName), 'utf8')).toBe('new')
    expect(await readFile(join(to, 'note.md'), 'utf8')).toBe('old')
    expect(isTemporaryName(hiddenName)).toBe(false)
  })

  it('says where both items are when another program takes the name after the trash', async () => {
    const racing = async (entryPath: string): Promise<void> => {
      await toTrash(entryPath)
      await writeFile(entryPath, 'saved by another program')
    }
    await expect(replace(racing)).rejects.toThrow(/back in its old folder.*is in the (Trash|Recycle Bin)/)

    expect(await readFile(join(to, 'note.md'), 'utf8')).toBe('saved by another program')
    expect(await readFile(join(from, 'note.md'), 'utf8')).toBe('new')
    expect(await readFile(join(trashFolder, 'note.md'), 'utf8')).toBe('old')
  })
})
