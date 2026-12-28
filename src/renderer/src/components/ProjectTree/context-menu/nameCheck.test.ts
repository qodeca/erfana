// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The tree's name dialogs ask the disk about the name that would really be made (DT-014, DT-046). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockDialogs } from '../__test__/testUtils'
import { shownFolder, withNameCheck } from './nameCheck'
import type { Dialogs } from './types'

const PROJECT = '/work/app'

describe('withNameCheck', () => {
  const checkConflict = vi.fn(async () => true)
  let raw: Dialogs
  let dialogs: Dialogs

  beforeEach(() => {
    checkConflict.mockClear()
    raw = createMockDialogs()
    dialogs = withNameCheck(raw, PROJECT, { checkConflict })
  })

  const words = { title: '', message: '' }
  /** The check the dialog got. */
  const checkOf = (open: keyof Dialogs): ((name: string) => Promise<boolean>) =>
    (vi.mocked(raw[open]).mock.calls[0][0] as { isNameTaken: (name: string) => Promise<boolean> }).isNameTaken

  it.each([
    ['notes', 'notes.md'],
    ['notes.txt', 'notes.txt.md'],
    ['notes.md', 'notes.md'],
    ['notes.markdown', 'notes.markdown']
  ])('asks about the file that %s becomes', async (typed, made) => {
    await dialogs.showNewFile({ ...words, parentPath: '/docs' })

    await expect(checkOf('showNewFile')(typed)).resolves.toBe(true)
    expect(checkConflict).toHaveBeenCalledExactlyOnceWith({ targetParentPath: '/work/app/docs', itemName: made })
  })

  it('asks in the project folder itself for a new folder at the top', async () => {
    await dialogs.showNewFolder({ ...words, parentPath: '/' })

    await checkOf('showNewFolder')('docs')
    expect(checkConflict).toHaveBeenCalledExactlyOnceWith({ targetParentPath: PROJECT, itemName: 'docs' })
  })

  describe('for a rename', () => {
    beforeEach(() =>
      dialogs.showRename({
        ...words, currentName: 'a.md', itemPath: '/work/app/docs/a.md', itemType: 'file', parentPath: '/work/app/docs', existingNames: []
      })
    )

    it('asks in the folder of the item, and shows that folder below the project', async () => {
      await expect(checkOf('showRename')('b.md')).resolves.toBe(true)
      expect(checkConflict).toHaveBeenCalledExactlyOnceWith({ targetParentPath: '/work/app/docs', itemName: 'b.md' })
      expect(raw.showRename).toHaveBeenCalledWith(expect.objectContaining({ parentPath: '/docs' }))
    })

    it('takes the item\'s own name in other letter case as free', async () => {
      await expect(checkOf('showRename')('A.md')).resolves.toBe(false)
      expect(checkConflict).not.toHaveBeenCalled()
    })
  })
})

describe('shownFolder', () => {
  it.each([
    ['/work/app/docs', PROJECT, '/docs'],
    [PROJECT, PROJECT, '/'],
    ['/anything', null, '/']
  ])('shows %s in %s as %s', (folder, project, shown) => {
    expect(shownFolder(folder, project)).toBe(shown)
  })
})
