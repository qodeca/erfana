// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { isHiddenLayerContents, registerLayerContents } from './layerContentsShown'

describe('layerContentsShown (#530)', () => {
  it('answers hidden only for a registered layer view that is hidden now', () => {
    const layer = {}
    let shown = false
    registerLayerContents(layer, () => shown)
    expect(isHiddenLayerContents(layer)).toBe(true)
    shown = true
    expect(isHiddenLayerContents(layer)).toBe(false)
    // Any other contents is not a layer view: never reported hidden.
    expect(isHiddenLayerContents({})).toBe(false)
  })
})
