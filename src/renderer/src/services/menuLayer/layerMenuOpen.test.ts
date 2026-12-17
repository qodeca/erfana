// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blurIntoMenuLayer, layerMenuOpen, markLayerMenu, resetLayerMenusForTests } from './layerMenuOpen'

afterEach(() => {
  resetLayerMenusForTests()
  vi.restoreAllMocks()
})

describe('layerMenuOpen (#530 D14)', () => {
  it('counts each open layer menu until it is marked closed', () => {
    markLayerMenu('a', true)
    markLayerMenu('b', true)
    markLayerMenu('a', false)
    expect(layerMenuOpen()).toBe(true)
    markLayerMenu('b', false)
    expect(layerMenuOpen()).toBe(false)
  })

  it('reads a blur to no element as the layer taking the keys only while a layer menu is open and the document lost focus', () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    expect(blurIntoMenuLayer(null)).toBe(false)
    markLayerMenu('a', true)
    expect(blurIntoMenuLayer(null)).toBe(true)
    // A blur to an element of this window is never the layer's.
    expect(blurIntoMenuLayer(document.body)).toBe(false)
    // Focus that dropped to the body – its element went – leaves the document focused: not the layer's.
    hasFocus.mockReturnValue(true)
    expect(blurIntoMenuLayer(null)).toBe(false)
  })
})
