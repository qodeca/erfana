// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Focus of a browser tab that opens: once, on the frame after it is drawn. */
import { renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOpeningFocus, type UseOpeningFocusOptions } from './useOpeningFocus'

const focusAddress = vi.fn()
const focusPage = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
})
afterEach(() => vi.useRealTimers())

function open(initial: Partial<UseOpeningFocusOptions>, strict = false): (next: Partial<UseOpeningFocusOptions>) => void {
  let options: UseOpeningFocusOptions = { place: null, visible: true, hasTab: true, focusAddress, focusPage, ...initial }
  const hook = renderHook((props: UseOpeningFocusOptions) => useOpeningFocus(props), { initialProps: options, wrapper: strict ? StrictMode : undefined })
  return next => {
    options = { ...options, ...next }
    hook.rerender(options)
  }
}

describe('useOpeningFocus', () => {
  it.each([
    ['address', focusAddress, focusPage],
    ['page', focusPage, focusAddress]
  ] as const)('focuses the %s of the opened tab, and nothing else', (place, wanted, other) => {
    open({ place })
    expect(wanted).not.toHaveBeenCalled()
    vi.advanceTimersToNextFrame()
    expect(wanted).toHaveBeenCalledOnce()
    expect(other).not.toHaveBeenCalled()
  })

  it('moves no focus for a tab that wants none', () => {
    open({ place: null })
    vi.advanceTimersToNextFrame()
    expect(focusAddress).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('waits for the tab of main before it asks the page, but not for the address bar', () => {
    const rerender = open({ place: 'page', hasTab: false })
    vi.advanceTimersToNextFrame()
    expect(focusPage).not.toHaveBeenCalled()
    rerender({ hasTab: true })
    vi.advanceTimersToNextFrame()
    expect(focusPage).toHaveBeenCalledOnce()

    open({ place: 'address', hasTab: false })
    vi.advanceTimersToNextFrame()
    expect(focusAddress).toHaveBeenCalledOnce()
  })

  it('asks again when the tab hides before the frame, and only once in all', () => {
    const rerender = open({ place: 'page' })
    rerender({ visible: false })
    vi.advanceTimersToNextFrame()
    expect(focusPage).not.toHaveBeenCalled()
    rerender({ visible: true })
    vi.advanceTimersToNextFrame()
    rerender({ visible: false })
    rerender({ visible: true })
    vi.advanceTimersToNextFrame()
    expect(focusPage).toHaveBeenCalledOnce()
  })

  it('focuses once under StrictMode, which runs the effect twice', () => {
    open({ place: 'page' }, true)
    vi.advanceTimersToNextFrame()
    expect(focusPage).toHaveBeenCalledOnce()
  })
})
