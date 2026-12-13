// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The roving tabindex of a `role="toolbar"` (#508; Toolbar card, "The
 * keyboard contract").
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { isTextField, toolbarControls, useRovingToolbar } from './useRovingToolbar'

function Toolbar({ backDisabled = false, folded = false, extra = false }: { backDisabled?: boolean; folded?: boolean; extra?: boolean }): JSX.Element {
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  useRovingToolbar(node)
  return (
    <>
      <button type="button">Before</button>
      <div ref={setNode} role="toolbar" aria-label="Browser toolbar">
        <button type="button" disabled={backDisabled}>
          Back
        </button>
        <button type="button" style={folded ? { visibility: 'hidden' } : undefined}>
          Reload
        </button>
        <input aria-label="Address" type="text" />
        <button type="button" aria-disabled="true">
          Open
        </button>
        <span hidden>
          <button type="button">Hidden</button>
        </span>
        <button type="button">More</button>
        {extra && <button type="button">Width</button>}
      </div>
      <button type="button">After</button>
    </>
  )
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name })
const address = (): HTMLElement => screen.getByRole('textbox', { name: 'Address' })
const stops = (): string[] =>
  [...screen.getByRole('toolbar').querySelectorAll<HTMLElement>('button, input')]
    .filter(control => control.tabIndex === 0)
    .map(control => control.getAttribute('aria-label') ?? control.textContent ?? '')
const press = (key: string, options: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(document.activeElement as HTMLElement, { key, ...options })
}

describe('useRovingToolbar', () => {
  it('makes the toolbar one Tab stop: the first control at tabindex 0, every other at -1', () => {
    render(<Toolbar />)
    expect(stops()).toEqual(['Back'])
    expect(button('Reload').tabIndex).toBe(-1)
    expect(address().tabIndex).toBe(-1)
    expect(button('More').tabIndex).toBe(-1)
  })

  it('moves with ← and →, wrapping at both ends, and jumps with Home and End', () => {
    render(<Toolbar />)
    act(() => button('Back').focus())
    press('ArrowRight')
    expect(button('Reload')).toHaveFocus()
    press('ArrowLeft')
    press('ArrowLeft')
    expect(button('More')).toHaveFocus()
    press('ArrowRight')
    expect(button('Back')).toHaveFocus()
    press('End')
    expect(button('More')).toHaveFocus()
    press('Home')
    expect(button('Back')).toHaveFocus()
  })

  it('reaches an aria-disabled control but skips a disabled or hidden one', () => {
    render(<Toolbar backDisabled folded />)
    // The first reachable control is the address field, which never holds the stop (QG-8 UX-01).
    expect(stops()).toEqual(['Open'])
    expect(toolbarControls(screen.getByRole('toolbar')).map(c => c.getAttribute('aria-label') ?? c.textContent)).toEqual(['Address', 'Open', 'More'])
    act(() => button('More').focus())
    press('ArrowRight')
    expect(address()).toHaveFocus()
    press('ArrowLeft', {})
    // In the field ← is the caret's: focus stays.
    expect(address()).toHaveFocus()
  })

  it('lets a text field keep ←, →, Home and End; another control moves into and out of it', () => {
    render(<Toolbar />)
    act(() => button('Reload').focus())
    press('ArrowRight')
    expect(address()).toHaveFocus()
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      press(key)
      expect(address(), key).toHaveFocus()
    }
    // The field never holds the stop: it stays on the control focused before it (QG-8 UX-01).
    expect(stops()).toEqual(['Reload'])
    expect(address().tabIndex).toBe(-1)
  })

  it('QG-8 UX-01: focus in the address, Shift+Tab out, Tab back in – the arrows reach More', () => {
    render(<Toolbar />)
    // Cmd/Ctrl+L or a click puts focus straight into the field.
    act(() => address().focus())
    expect(stops()).toEqual(['Back'])
    // Shift+Tab out of the toolbar.
    act(() => button('Before').focus())
    // Tab back in lands on the one stop, which is not the field.
    const stop = [...screen.getByRole('toolbar').querySelectorAll<HTMLElement>('button, input')].find(control => control.tabIndex === 0)
    expect(stop).toBeDefined()
    act(() => stop!.focus())
    expect(button('Back')).toHaveFocus()
    press('ArrowLeft')
    expect(button('More')).toHaveFocus()
  })

  it('names the stop by its attribute, so [tabindex="0"] finds it (BrowserPanel focusToolbar)', () => {
    render(<Toolbar />)
    expect(screen.getByRole('toolbar').querySelector('[tabindex="0"]')).toBe(button('Back'))
  })

  it('QG-8 UX-01: a toolbar of text fields only still has one stop', () => {
    function Fields(): JSX.Element {
      const [node, setNode] = useState<HTMLDivElement | null>(null)
      useRovingToolbar(node)
      return (
        <div ref={setNode} role="toolbar" aria-label="Fields">
          <input aria-label="One" type="text" />
          <input aria-label="Two" type="search" />
        </div>
      )
    }
    render(<Fields />)
    expect(stops()).toEqual(['One'])
  })

  it('moves the one stop to the control last focused – by a click, F6 or Cmd/Ctrl+L as well as the arrows', () => {
    render(<Toolbar />)
    act(() => button('More').focus())
    expect(stops()).toEqual(['More'])
    act(() => button('After').focus())
    // Leaving keeps the stop, so Shift+Tab back returns to More.
    expect(stops()).toEqual(['More'])
  })

  it('ignores modified arrows and keys it does not own', () => {
    render(<Toolbar />)
    act(() => button('Back').focus())
    press('ArrowRight', { altKey: true })
    press('ArrowRight', { metaKey: true })
    press('ArrowDown')
    press('Tab')
    expect(button('Back')).toHaveFocus()
  })

  it('hands the stop on when its control disables, and follows a control that appears', async () => {
    const { rerender } = render(<Toolbar />)
    expect(stops()).toEqual(['Back'])
    rerender(<Toolbar backDisabled extra />)
    // The DOM change is read in a mutation observer's microtask.
    await act(async () => undefined)
    expect(stops()).toEqual(['Reload'])
    expect(button('Width').tabIndex).toBe(-1)
    act(() => button('Width').focus())
    rerender(<Toolbar backDisabled />)
    await act(async () => undefined)
    expect(stops()).toEqual(['Reload'])
  })

  it('stops when the toolbar unmounts, and does nothing without an element', () => {
    const { unmount } = render(<Toolbar />)
    unmount()
    function Empty(): JSX.Element {
      useRovingToolbar(null)
      return <button type="button">Alone</button>
    }
    render(<Empty />)
    expect(screen.getByRole('button', { name: 'Alone' }).tabIndex).toBe(0)
  })
})

describe('isTextField', () => {
  it('names the fields whose caret takes the arrows', () => {
    expect(isTextField(document.createElement('textarea'))).toBe(true)
    const text = document.createElement('input')
    expect(isTextField(text)).toBe(true)
    const check = document.createElement('input')
    check.type = 'checkbox'
    expect(isTextField(check)).toBe(false)
    expect(isTextField(document.createElement('button'))).toBe(false)
  })
})
