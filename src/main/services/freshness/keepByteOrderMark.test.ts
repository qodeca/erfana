// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A save keeps the byte order mark that the file on the disk has (DT-013), on real files. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { keepByteOrderMark } from './keepByteOrderMark'

const MARK = '\ufeff'

describe('keepByteOrderMark', () => {
  let folder: string
  let file: string

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'erfana-bom-'))
    file = join(folder, 'note.md')
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))

  it('puts the mark of the file back in front of the text', async () => {
    await writeFile(file, `${MARK}old`)
    await expect(keepByteOrderMark(file, 'new')).resolves.toBe(`${MARK}new`)
  })

  it('never writes a second mark', async () => {
    await writeFile(file, `${MARK}old`)
    await expect(keepByteOrderMark(file, `${MARK}new`)).resolves.toBe(`${MARK}new`)
  })

  it.each([
    ['has no mark', 'old'],
    ['is empty', ''],
    ['is shorter than a mark', 'a'],
    ['has the mark later in the text', `a${MARK}`]
  ])('leaves the text alone when the file %s', async (_why, onDisk) => {
    await writeFile(file, onDisk)
    await expect(keepByteOrderMark(file, 'new')).resolves.toBe('new')
  })

  it('leaves the text alone when the file is gone', async () => {
    await expect(keepByteOrderMark(file, 'new')).resolves.toBe('new')
  })
})
