// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A row-2 dropdown's button (#530 slice 10): click toggles, the arrows open,
 * and – QG-8 #3 – pressing the button of the open dropdown closes it whether
 * the menu is in the DOM (the press arrives first) or in the layer (the
 * layer's close may arrive first), and that press's click never reopens it.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENER_PRESS_GRACE_MS, useRowDropdown, type RowDropdown } from './useRowDropdown'
import type { StillSurface } from './useStillSurface'

/** The hook's latest answer, reported from an effect (never written during render). */
let latest: RowDropdown

function Harness({ disabled = false, still }: { disabled?: boolean; still?: StillSurface }): JSX.Element {
  const dropdown = useRowDropdown(still, disabled)
  useEffect(() => {
    latest = dropdown
  })
  return (
    <button type="button" {...dropdown.buttonProps}>
      Page width
    </button>
  )
}

function button(): HTMLElement {
  return screen.getByRole('button', { name: 'Page width' })
}

/**
 * A pointer event with its button: jsdom has no `PointerEvent`, so `fireEvent.pointerDown` would carry none; a
 * `MouseEvent` of the pointer type does, and React hears it as the pointer event.
 */
function pointer(type: 'pointerdown' | 'pointerup', button: number): void {
  fireEvent(screen.getByRole('button', { name: 'Page width' }), new MouseEvent(type, { bubbles: true, button }))
}

/** A full pointer press on the button: down, then the click it ends in. */
function press(): void {
  pointer('pointerdown', 0)
  pointer('pointerup', 0)
  fireEvent.click(button())
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useRowDropdown', () => {
  it('a click toggles the menu, and the arrows open it on the first or the last item', () => {
    render(<Harness />)
    press()
    expect(latest.isOpen).toBe(true)
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    expect(latest.menuProps.initialFocus).toBe('first')
    press()
    expect(latest.isOpen).toBe(false)
    fireEvent.keyDown(button(), { key: 'ArrowUp' })
    expect(latest.isOpen).toBe(true)
    expect(latest.menuProps.initialFocus).toBe('last')
  })

  it('closes the open menu, and lets its still go, when it is disabled while open; enabled again it stays closed', () => {
    const still = { open: vi.fn((show: () => void) => show()), close: vi.fn() } as unknown as StillSurface
    const { rerender } = render(<Harness still={still} />)
    press()
    expect(latest.isOpen).toBe(true)
    rerender(<Harness still={still} disabled />)
    expect(latest.isOpen).toBe(false)
    expect(still.close).toHaveBeenCalledOnce()
    rerender(<Harness still={still} />)
    expect(latest.isOpen).toBe(false)
    expect(button()).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens nothing, and lets the still go, when it is disabled between the still request and the still', () => {
    let showStill: () => void = () => undefined
    const still = { open: vi.fn((show: () => void) => void (showStill = show)), close: vi.fn() } as unknown as StillSurface
    const { rerender } = render(<Harness still={still} />)
    press()
    expect(still.open).toHaveBeenCalledOnce()
    // The Select menu comes up while the page's still is being taken.
    rerender(<Harness still={still} disabled />)
    act(() => showStill())
    expect(latest.isOpen).toBe(false)
    expect(still.close).toHaveBeenCalledOnce()
    rerender(<Harness still={still} />)
    expect(latest.isOpen).toBe(false)
    expect(button()).toHaveAttribute('aria-expanded', 'false')
  })

  it('a disabled dropdown opens nothing', () => {
    render(<Harness disabled />)
    press()
    fireEvent.keyDown(button(), { key: 'ArrowDown' })
    expect(latest.isOpen).toBe(false)
  })

  it('DOM menu: a press on the open dropdown’s button closes it, the menu closing during the press', () => {
    render(<Harness />)
    press()
    pointer('pointerdown', 0)
    // The layer's close lands between the press and its click.
    act(() => latest.menuProps.onClose())
    fireEvent.click(button())
    expect(latest.isOpen).toBe(false)
  })

  it('layer menu: the close that the press caused arrives BEFORE the press, and the click still does not reopen (QG-8 #3)', () => {
    render(<Harness />)
    press()
    // The press took the layer's focus: the layer dismissed the menu as `outside` (MenuLayerHost).
    act(() => latest.menuProps.onClose('outside'))
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS - 1)
    press()
    expect(latest.isOpen).toBe(false)
  })

  it('a window blur (`blur`) starts the grace too: a press just after it does not reopen the menu', () => {
    render(<Harness />)
    press()
    act(() => latest.menuProps.onClose('blur'))
    press()
    expect(latest.isOpen).toBe(false)
  })

  it('a press with another button than the primary claims nothing: its click is not swallowed', () => {
    render(<Harness />)
    press()
    act(() => latest.menuProps.onClose('outside'))
    pointer('pointerdown', 2)
    fireEvent.click(button())
    expect(latest.isOpen).toBe(true)
  })

  it('a press that never reached its click leaves no claim: a later click with no press (assistive technology) opens the menu', () => {
    render(<Harness />)
    press()
    pointer('pointerdown', 0)
    act(() => latest.menuProps.onClose('outside'))
    // Released off the button: no pointerup here, no click. Later a screen reader clicks the button.
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    fireEvent.click(button())
    expect(latest.isOpen).toBe(true)
  })

  it('a cancelled press leaves no claim: the next click opens the menu at once', () => {
    render(<Harness />)
    press()
    pointer('pointerdown', 0)
    act(() => latest.menuProps.onClose('outside'))
    fireEvent.pointerCancel(button())
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    fireEvent.click(button())
    expect(latest.isOpen).toBe(true)
  })

  it('a long primary press keeps its claim through its release: its click still only closes', () => {
    render(<Harness />)
    press()
    pointer('pointerdown', 0)
    act(() => latest.menuProps.onClose('outside'))
    vi.setSystemTime(Date.now() + 2 * OPENER_PRESS_GRACE_MS)
    pointer('pointerup', 0)
    fireEvent.click(button())
    expect(latest.isOpen).toBe(false)
  })

  it.each([undefined, 'escape', 'tab'] as const)('a close no press caused (%s: an item, Escape, Tab) starts no grace: the next press opens it', (reason) => {
    render(<Harness />)
    press()
    act(() => latest.menuProps.onClose(reason))
    press()
    expect(latest.isOpen).toBe(true)
  })

  it('a press well after the menu closed opens it again', () => {
    render(<Harness />)
    press()
    act(() => latest.menuProps.onClose('outside'))
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    press()
    expect(latest.isOpen).toBe(true)
  })

  it('a key’s click after a press that never clicked opens the menu (no claim is left behind)', () => {
    render(<Harness />)
    press()
    pointer('pointerdown', 0)
    act(() => latest.menuProps.onClose('blur'))
    // The pointer was dragged off: no click. Later the user presses Enter on the button.
    vi.setSystemTime(Date.now() + OPENER_PRESS_GRACE_MS)
    fireEvent.keyDown(button(), { key: 'Enter' })
    fireEvent.click(button())
    expect(latest.isOpen).toBe(true)
  })
})
