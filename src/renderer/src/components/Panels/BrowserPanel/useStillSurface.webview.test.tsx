// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** On the `<webview>` engine (engine plan A7) every browser surface opens at once, holding no picture. */
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const still = vi.hoisted(() => ({ hold: vi.fn(), release: vi.fn() }))
vi.mock('../../../services/browser/browserStill', () => ({ browserStill: still }))

import { useStillSurface } from './useStillSurface'
import { setBrowserPagesInDomForTests } from '../../../services/browser/pageHost/pagesInDom'

afterEach(() => {
  setBrowserPagesInDomForTests(null)
  vi.clearAllMocks()
})

describe('useStillSurface on DOM pages (engine plan A7)', () => {
  it.each([
    ['the address suggestions', {}],
    ['a dropdown menu, menu layer not ready', { menu: true }]
  ])('opens %s at once with no picture', (_name, options) => {
    setBrowserPagesInDomForTests(true)
    const { result } = renderHook(() => useStillSurface('tab-1', 'suggestions', options))
    const show = vi.fn()
    result.current.open(show)
    expect(show).toHaveBeenCalledOnce()
    expect(still.hold).not.toHaveBeenCalled()
  })

  it('still asks for the picture on native pages', () => {
    setBrowserPagesInDomForTests(false)
    still.hold.mockReturnValueOnce(new Promise(() => undefined))
    const { result } = renderHook(() => useStillSurface('tab-1', 'suggestions'))
    result.current.open(vi.fn())
    expect(still.hold).toHaveBeenCalledWith('tab-1', 'suggestions')
  })
})
