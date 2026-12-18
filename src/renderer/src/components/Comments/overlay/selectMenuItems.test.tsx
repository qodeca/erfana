// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one Select-menu builder (#530 slice 5, T21): the same order and icons in
 * every tab; Add comment greyed out without a reason line when the comment
 * cannot be saved; no comment item and no leading separator for `null`;
 * "Open thread" leads only on commented words.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { TEST_IDS } from '../../../constants/testids'
import { joinSelectMenu, selectMenuCommentItems, selectMenuItems, type SelectMenuComment } from './selectMenuItems'

const PROMPTS: ContextMenuItem[] = ['Explain', 'Ask', 'Change', 'Prompt'].map(label => ({ label, action: vi.fn() }))

/** The menu as a reader scans it: labels, `|` for a separator. */
const shape = (items: readonly ContextMenuItem[]): string[] => items.map(item => (item.separator ? '|' : item.label))

/** The lucide class of an item's icon. */
function iconOf(item: ContextMenuItem): string | null {
  const { container } = render(<>{item.icon}</>)
  return [...(container.querySelector('svg')?.classList ?? [])].find(name => name.startsWith('lucide-') && name !== 'lucide-icon') ?? null
}

describe('selectMenuItems (#530)', () => {
  it('enabled: Add comment, a separator, then the prompts in their order', () => {
    const open = vi.fn()
    const items = selectMenuItems({ comment: { state: 'enabled', open }, prompts: PROMPTS })
    expect(shape(items)).toEqual(['Add comment', '|', 'Explain', 'Ask', 'Change', 'Prompt'])
    expect(items[0]).toMatchObject({ testId: TEST_IDS.COMMENT_MENU_ADD })
    expect(items[0].disabled).toBeUndefined()
    expect(iconOf(items[0])).toBe('lucide-message-square-plus')
    items[0].action()
    expect(open).toHaveBeenCalledOnce()
  })

  it('unavailable: Add comment greyed out in its slot, with no reason, doing nothing', () => {
    const items = selectMenuItems({ comment: { state: 'unavailable' }, prompts: PROMPTS })
    expect(shape(items)).toEqual(['Add comment', '|', 'Explain', 'Ask', 'Change', 'Prompt'])
    expect(items[0].disabled).toBe(true)
    expect(items[0].reason).toBeUndefined()
    expect(() => items[0].action()).not.toThrow()
  })

  it('null: no comment item and no leading separator – the menu starts with Explain', () => {
    const items = selectMenuItems({ comment: null, prompts: PROMPTS })
    expect(shape(items)).toEqual(['Explain', 'Ask', 'Change', 'Prompt'])
  })

  it('Open thread leads only on commented words, with its own icon, and works while Add comment is unavailable', () => {
    const openThread = vi.fn()
    const items = selectMenuItems({ comment: { state: 'unavailable' }, openThread, prompts: PROMPTS })
    expect(shape(items)).toEqual(['Open thread', 'Add comment', '|', 'Explain', 'Ask', 'Change', 'Prompt'])
    expect(items[0]).toMatchObject({ testId: TEST_IDS.COMMENT_MENU_OPEN_THREAD })
    expect(items[0].disabled).toBeUndefined()
    expect(iconOf(items[0])).toBe('lucide-message-square-text')
    items[0].action()
    expect(openThread).toHaveBeenCalledOnce()
  })

  it.each<[string, SelectMenuComment]>([
    ['enabled', { state: 'enabled', open: vi.fn() }],
    ['unavailable', { state: 'unavailable' }],
    ['null', null]
  ])('the same order in every tab (%s): comment items never come between the prompts', (_state, comment) => {
    const items = selectMenuItems({ comment, prompts: [...PROMPTS, { label: 'Visualize', action: vi.fn() }] })
    expect(shape(items).slice(-5)).toEqual(['Explain', 'Ask', 'Change', 'Prompt', 'Visualize'])
  })

  it('no label ends in "…"', () => {
    const items = selectMenuCommentItems({ comment: { state: 'enabled', open: vi.fn() }, openThread: vi.fn() })
    for (const item of items) expect(item.label).not.toMatch(/…$/)
  })

  it('joinSelectMenu: no separator at either end', () => {
    expect(shape(joinSelectMenu([], PROMPTS))).toEqual(['Explain', 'Ask', 'Change', 'Prompt'])
    expect(shape(joinSelectMenu(selectMenuCommentItems({ comment: { state: 'unavailable' } }), []))).toEqual(['Add comment'])
    expect(joinSelectMenu([], [])).toEqual([])
  })
})
