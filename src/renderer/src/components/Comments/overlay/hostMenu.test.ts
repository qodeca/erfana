// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The renderer host's Select menu comment items (#509 D17, M33; #530 slice 5):
 * "Open thread" first after a click on commented words, then the one "Add
 * comment" – on the selection when there is one – greyed out without a reason
 * line when no comment can be saved (owner, 2026-12-14).
 */
import { describe, expect, it, vi } from 'vitest'
import { MARKDOWN_WORDS, MD_SURFACE_COPY, SELECTION_COPY } from '../commentCopyWords'
import { TEST_IDS } from '../../../constants/testids'
import { hostMenuItems, hostMenuLabel, hostSelectMenuName, targetlessMenu } from './hostMenu'
import { MARKDOWN_SELECT_WORDS } from '../selectModeWords'

const input = { tag: 'li', blocked: null, refused: null, words: MARKDOWN_WORDS }

describe('hostMenu in Select mode (#509, #530)', () => {
  it('M33: with a clicked thread, "Open thread" comes first and runs its action; Add comment follows', () => {
    const openThread = vi.fn()
    const items = hostMenuItems(input, { open: vi.fn(), openThread })
    expect(items.map(item => item.label)).toEqual([MARKDOWN_SELECT_WORDS.openThread, MD_SURFACE_COPY.addComment])
    expect(items[0].testId).toBe(TEST_IDS.COMMENT_MENU_OPEN_THREAD)
    items[0].action?.()
    expect(openThread).toHaveBeenCalledTimes(1)
  })

  it('M33: "Open thread" stays usable while a new comment cannot be written – it only reads', () => {
    const items = hostMenuItems({ ...input, blocked: 'notes.md is read-only.' }, { open: vi.fn(), openThread: vi.fn() })
    expect(items[0].disabled).toBeUndefined()
    expect(items[1]).toMatchObject({ label: MD_SURFACE_COPY.addComment, disabled: true })
  })

  it('without a clicked thread there is one item, Add comment, on the whole target', () => {
    const open = vi.fn()
    const items = hostMenuItems(input, { open })
    expect(items.map(item => item.label)).toEqual([MD_SURFACE_COPY.addComment])
    items[0].action()
    expect(open).toHaveBeenCalledOnce()
  })

  it('T14: with a selection the one comment item is Add comment, on the selected words', () => {
    const open = vi.fn()
    const openWords = vi.fn()
    const items = hostMenuItems({ ...input, selection: true }, { open, openWords })
    expect(items.map(item => item.label)).toEqual([MD_SURFACE_COPY.addComment])
    expect(items.map(item => item.label)).not.toContain(SELECTION_COPY.commentOnWhole('list item'))
    items[0].action()
    expect(openWords).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
  })

  it.each([
    ['the frontmatter', { tag: 'frontmatter', refused: 'File settings take no comment.' }],
    ['a read-only file', { blocked: 'notes.md is read-only.' }]
  ])('greys out Add comment on %s, with no reason line (owner, 2026-12-14)', (_case, change) => {
    const open = vi.fn()
    for (const selection of [false, true]) {
      const [item] = hostMenuItems({ ...input, ...change, selection }, { open, openWords: open })
      expect(item).toMatchObject({ label: MD_SURFACE_COPY.addComment, disabled: true })
      expect(item.reason).toBeUndefined()
      item.action()
    }
    expect(open).not.toHaveBeenCalled()
  })

  it('the menu is named after its target as the header said it – there is no header any more (#530)', () => {
    expect(hostSelectMenuName(input, 14)).toBe('List item, line 14')
    expect(hostSelectMenuName({ ...input, tag: 'frontmatter' }, 1)).toBe('Frontmatter')
    expect(hostSelectMenuName({ ...input, selection: true }, 14)).toBe(SELECTION_COPY.menuLabel)
    expect(hostMenuLabel(input)).toBe('List item')
    expect(hostMenuLabel({ ...input, tag: 'frontmatter' })).toBe('Frontmatter')
    expect(hostMenuLabel({ ...input, selection: true })).toBe(SELECTION_COPY.menuLabel)
  })

  it('a click off every target: the bare menu, Add comment greyed out, no reason line', () => {
    const menu = targetlessMenu(MARKDOWN_WORDS)
    expect(menu).toMatchObject({ label: MARKDOWN_WORDS.noTarget.label, mode: true, target: null })
    expect(menu.items).toHaveLength(1)
    expect(menu.items[0]).toMatchObject({ label: MD_SURFACE_COPY.addComment, disabled: true })
    expect(menu.items[0].reason).toBeUndefined()
  })
})
