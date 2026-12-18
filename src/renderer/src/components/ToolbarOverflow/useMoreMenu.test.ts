// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { act, renderHook } from '@testing-library/react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENER_PRESS_GRACE_MS } from '../ContextMenu/useOpenerPress'
import { useMoreMenu, type MoreMenu } from './useMoreMenu'

function press(menu: () => MoreMenu): void {
  act(() => menu().buttonHandlers.onPointerDown({ button: 0 }))
  act(() => menu().buttonHandlers.onClick())
}

function key(menu: () => MoreMenu, name: string): { prevented: boolean } {
  const event = { key: name, prevented: false, preventDefault() { this.prevented = true } }
  act(() => menu().buttonHandlers.onKeyDown(event as unknown as ReactKeyboardEvent<HTMLButtonElement>))
  return event
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useMoreMenu', () => {
  it('a click toggles; ↓ opens on the first item, ↑ on the last', () => {
    const { result } = renderHook(() => useMoreMenu())
    const menu = (): MoreMenu => result.current
    press(menu)
    expect(menu().open).toBe('first')
    press(menu)
    expect(menu().open).toBeNull()
    expect(key(menu, 'ArrowUp').prevented).toBe(true)
    expect(menu().open).toBe('last')
    act(() => menu().close())
    key(menu, 'ArrowDown')
    expect(menu().open).toBe('first')
    expect(key(menu, 'a').prevented).toBe(false)
  })

  it('layer menu: the dismissal a press on … caused arrives before the press, and the click does not reopen it (QG-8 #3)', () => {
    const { result } = renderHook(() => useMoreMenu())
    const menu = (): MoreMenu => result.current
    press(menu)
    // The press took the layer's focus: the layer dismissed the menu as `outside` (MenuLayerHost).
    act(() => menu().closedByMenu('outside'))
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS - 1)
    press(menu)
    expect(menu().open).toBeNull()
  })

  it('a window blur (`blur`) starts the grace too: a press on … just after it does not reopen the menu', () => {
    const { result } = renderHook(() => useMoreMenu())
    const menu = (): MoreMenu => result.current
    press(menu)
    act(() => menu().closedByMenu('blur'))
    press(menu)
    expect(menu().open).toBeNull()
  })

  it('Escape or an item, then an immediate press, opens it again; a resize starts no grace either', () => {
    const { result } = renderHook(() => useMoreMenu())
    const menu = (): MoreMenu => result.current
    press(menu)
    act(() => menu().closedByMenu('escape'))
    press(menu)
    expect(menu().open).toBe('first')
    act(() => menu().closedByMenu())
    press(menu)
    expect(menu().open).toBe('first')
    act(() => menu().close())
    press(menu)
    expect(menu().open).toBe('first')
  })
})
