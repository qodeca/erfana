// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The renderer host's menu items in Select mode (#509 D17, M33): "Open thread"
 * first after a click on commented words, and the header naming the target.
 */
import { describe, expect, it, vi } from 'vitest'
import { MARKDOWN_WORDS, MD_SURFACE_COPY, SELECTION_COPY } from '../commentCopyWords'
import { TEST_IDS } from '../../../constants/testids'
import { hostMenuHeader, hostMenuItems } from './hostMenu'
import { MARKDOWN_SELECT_WORDS } from '../selectModeWords'

const input = { mode: true, tag: 'li', blocked: null, refused: null, words: MARKDOWN_WORDS }

describe('hostMenu in Select mode (#509)', () => {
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
    expect(items[1]).toMatchObject({ disabled: true, reason: 'notes.md is read-only.' })
  })

  it('without a clicked thread the items are unchanged', () => {
    expect(hostMenuItems(input, { open: vi.fn() }).map(item => item.label)).toEqual([MD_SURFACE_COPY.addComment])
    expect(hostMenuItems({ ...input, selection: true }, { open: vi.fn() }).map(item => item.label)).toEqual([
      SELECTION_COPY.commentOnSelection,
      SELECTION_COPY.commentOnWhole('list item')
    ])
  })

  it('the header names the target as the mode tab does, in Select mode only, and never for a selection', () => {
    expect(hostMenuHeader(input, 14)).toBe('List item, line 14')
    expect(hostMenuHeader({ ...input, tag: 'frontmatter' }, 1)).toBe('Frontmatter')
    expect(hostMenuHeader({ ...input, mode: false }, 14)).toBeUndefined()
    expect(hostMenuHeader({ ...input, selection: true }, 14)).toBeUndefined()
  })
})
