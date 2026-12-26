// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSearchStore } from '../stores/useSearchStore'
import { useActivePanelSearch } from './useActivePanelSearch'

vi.mock('../utils/platform', () => ({ isMacOS: () => false }))

const search = () => useSearchStore.getState()
const tab = (active: boolean) => {
  const clearHighlights = vi.fn()
  return { clearHighlights, ...renderHook((props) => useActivePanelSearch({ ...props, clearHighlights }), { initialProps: { active } }) }
}
const findKey = (): void => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true })))
}
/** Find is open with a word and a result, as the tab in front left it. */
const searchFor = (query: string): void => {
  act(() => {
    search().openSearch(query)
    search().setMatches([{ id: '1', line: 0, startColumn: 0, endColumn: 3, text: query }])
  })
}

beforeEach(() => search().resetSearch())

describe('useActivePanelSearch', () => {
  it('opens Find one time with two tabs mounted, for the one in front', () => {
    const open = vi.spyOn(search(), 'openSearch')
    tab(true)
    tab(false)
    findKey()
    expect(open).toHaveBeenCalledTimes(1)
    open.mockRestore()
  })

  it('leaving the tab closes Find: no words, no count, no marks are left for the next tab', () => {
    const { rerender, clearHighlights } = tab(true)
    searchFor('one')
    rerender({ active: false })
    expect(search()).toMatchObject({ isOpen: false, query: '', matches: [], count: { total: 0 } })
    expect(clearHighlights).toHaveBeenCalledOnce()
  })

  it('leaving the tab does not pull focus back to it later', () => {
    const { rerender } = tab(true)
    searchFor('one')
    act(() => search().savePreviousFocus(document.body))
    rerender({ active: false })
    expect(search().previousFocusElement).toBeNull()
  })

  it('closing the tab in front closes Find too', () => {
    const { unmount } = tab(true)
    searchFor('one')
    unmount()
    expect(search().isOpen).toBe(false)
  })

  it('a tab behind that goes away leaves the Find of the tab in front alone', () => {
    const { unmount, clearHighlights } = tab(false)
    searchFor('one')
    unmount()
    expect(search()).toMatchObject({ isOpen: true, query: 'one' })
    expect(clearHighlights).not.toHaveBeenCalled()
  })

  it('leaving a tab with Find closed touches nothing', () => {
    const { rerender, clearHighlights } = tab(true)
    rerender({ active: false })
    expect(clearHighlights).not.toHaveBeenCalled()
  })
})
