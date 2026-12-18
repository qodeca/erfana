// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENER_PRESS_GRACE_MS, useOpenerPress, type OpenerPress } from './useOpenerPress'

/** A pointer press on the opener: down, then the click it ends in; answers whether the click only closes. */
function press(opener: OpenerPress): boolean {
  act(() => opener.onPointerDown({ button: 0 }))
  return opener.clickCloses()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useOpenerPress (QG-8 #3)', () => {
  it('a press that starts while the menu is open only closes it', () => {
    const { result } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    expect(press(result.current)).toBe(true)
  })

  it.each(['blur', 'outside'] as const)('a press within the grace after the layer dismissed the menu for %s only closes it', (reason) => {
    const { result, rerender } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    act(() => result.current.menuClosed(reason))
    rerender({ open: false })
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS - 1)
    expect(press(result.current)).toBe(true)
  })

  it('the grace ends: a press after it opens the menu', () => {
    const { result, rerender } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    act(() => result.current.menuClosed('blur'))
    rerender({ open: false })
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    expect(press(result.current)).toBe(false)
  })

  it.each([undefined, 'escape', 'tab', 'replaced', 'failed'] as const)('a close no press on the opener caused (%s) starts no grace', (reason) => {
    const { result, rerender } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    act(() => result.current.menuClosed(reason))
    rerender({ open: false })
    expect(press(result.current)).toBe(false)
  })

  it('only a primary press claims: a secondary or middle press on the open menu\'s button leaves its click alone', () => {
    const { result } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    for (const button of [1, 2]) {
      act(() => result.current.onPointerDown({ button }))
      expect(result.current.clickCloses()).toBe(false)
    }
  })

  it('the claim expires with the grace after the press\'s last event on the button, and a cancel drops it', () => {
    const { result } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    act(() => result.current.onPointerDown({ button: 0 }))
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    // No release on the button and no click: a later synthetic click is not swallowed.
    expect(result.current.clickCloses()).toBe(false)
    act(() => result.current.onPointerDown({ button: 0 }))
    vi.setSystemTime(Date.now() + 2 * OPENER_PRESS_GRACE_MS)
    act(() => result.current.onPointerUp())
    expect(result.current.clickCloses()).toBe(true)
    act(() => result.current.onPointerDown({ button: 0 }))
    act(() => result.current.onPointerCancel())
    expect(result.current.clickCloses()).toBe(false)
  })

  it('a click answers once per press, and a key leaves no claim behind', () => {
    const { result } = renderHook(({ open }) => useOpenerPress(open), { initialProps: { open: true } })
    act(() => result.current.onPointerDown({ button: 0 }))
    act(() => result.current.keyPressed())
    expect(result.current.clickCloses()).toBe(false)
    act(() => result.current.onPointerDown({ button: 0 }))
    expect(result.current.clickCloses()).toBe(true)
    expect(result.current.clickCloses()).toBe(false)
  })
})
