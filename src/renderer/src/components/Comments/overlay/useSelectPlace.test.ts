// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the Select-mode tab says focus is (#507 D20).
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { focusPlaceOf, useSelectPlace } from './useSelectPlace'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('useSelectPlace (#507 D20)', () => {
  it('a focused element inside a modal dialog is the dialog; anything else is the page', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><textarea id="field"></textarea></div><p id="block" tabindex="-1"></p>'
    expect(focusPlaceOf(document.getElementById('field'))).toBe('dialog')
    expect(focusPlaceOf(document.getElementById('block'))).toBe('page')
    expect(focusPlaceOf(null)).toBe('page')
  })

  it('#530: focus in another panel is "out" while the document has focus; on the tab, or with no tab given, it is not', () => {
    document.body.innerHTML = '<section id="tab"><p id="block" tabindex="-1"></p></section><button id="terminal"></button>'
    const tab = document.getElementById('tab')
    const terminal = document.getElementById('terminal')
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    expect(focusPlaceOf(terminal, tab)).toBe('out')
    expect(focusPlaceOf(document.getElementById('block'), tab)).toBe('page')
    expect(focusPlaceOf(terminal)).toBe('page')
    expect(focusPlaceOf(document.body, tab)).toBe('page')
    // A native page view (or another app) has focus: the document cannot tell where it went.
    focused.mockReturnValue(false)
    expect(focusPlaceOf(terminal, tab)).toBe('page')
    focused.mockRestore()
  })

  it('#530: the place follows focus into another panel and back', () => {
    document.body.innerHTML = '<section id="tab"><p id="block" tabindex="-1"></p></section><button id="terminal"></button>'
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const { result } = renderHook(() => useSelectPlace(true, false, () => document.getElementById('tab')))
    act(() => document.getElementById('terminal')?.focus())
    expect(result.current).toBe('out')
    act(() => document.getElementById('block')?.focus())
    expect(result.current).toBe('page')
    focused.mockRestore()
  })

  it('QG-8 F10: a dialog that closes and drops focus on the body reads as the page again', async () => {
    document.body.innerHTML = '<div id="dlg" role="dialog" aria-modal="true"><button id="ok"></button></div>'
    const { result } = renderHook(() => useSelectPlace(true, false))
    act(() => document.getElementById('ok')?.focus())
    expect(result.current).toBe('dialog')
    // The dialog lets focus go as it closes: focus falls to <body>, and no focusin follows.
    await act(async () => {
      document.getElementById('ok')?.blur()
      document.getElementById('dlg')?.remove()
      await Promise.resolve()
    })
    expect(document.activeElement).toBe(document.body)
    expect(result.current).toBe('page')
  })

  it('stops listening once the mode goes off', async () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><button id="ok"></button></div>'
    const { result, rerender } = renderHook(({ on }) => useSelectPlace(on, false), { initialProps: { on: true } })
    rerender({ on: false })
    await act(async () => {
      document.getElementById('ok')?.focus()
      await Promise.resolve()
    })
    expect(result.current).toBe('page')
  })

  it('follows focus while the mode is on; an open menu wins; off is always the page', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><button id="ok"></button></div><p id="block" tabindex="-1"></p>'
    const { result, rerender } = renderHook(({ on, menu }) => useSelectPlace(on, menu), { initialProps: { on: true, menu: false } })
    expect(result.current).toBe('page')
    act(() => document.getElementById('ok')?.focus())
    expect(result.current).toBe('dialog')
    rerender({ on: true, menu: true })
    expect(result.current).toBe('menu')
    rerender({ on: true, menu: false })
    act(() => document.getElementById('block')?.focus())
    expect(result.current).toBe('page')
    act(() => document.getElementById('ok')?.focus())
    rerender({ on: false, menu: true })
    expect(result.current).toBe('page')
  })
})
