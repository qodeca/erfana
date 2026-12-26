// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listNameConflicts, pickReplaced } from './nameConflict'

describe('listNameConflicts', () => {
  let folder: string
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'erfana-name-conflict-'))
    await writeFile(join(folder, 'Notes.md'), '')
    await writeFile(join(folder, 'other.md'), '')
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))

  it('answers the name on the disk, not the name asked for', async () => {
    expect(await listNameConflicts(folder, 'notes.MD')).toEqual(['Notes.md'])
  })

  it('answers nothing for a free name and for a folder that is not there', async () => {
    expect(await listNameConflicts(folder, 'free.md')).toEqual([])
    expect(await listNameConflicts(join(folder, 'gone'), 'notes.md')).toEqual([])
  })
})

describe('pickReplaced', () => {
  it('takes the only item, under its real name', () => {
    expect(pickReplaced(['Docs'], 'docs')).toBe('Docs')
  })

  it('prefers the exact name when items in other letter case are beside it', () => {
    expect(pickReplaced(['DOCS', 'Docs', 'docs'], 'docs')).toBe('docs')
  })

  it('refuses to guess between several items in other letter case', () => {
    expect(() => pickReplaced(['DOCS', 'Docs'], 'docs')).toThrow('Cannot replace "docs" because several items')
  })
})
