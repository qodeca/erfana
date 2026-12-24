// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { selectEngine, webviewTagFor } from './engineSelector'

describe('selectEngine', () => {
  it("Erfana's own Electron build hosts pages in a <webview>", () => {
    const choice = selectEngine({ engine: 'own' })
    expect(choice.engine).toBe('webview')
    expect(webviewTagFor(choice)).toBe(true)
  })
  // G-15 (docs/security.md, T15): on stock Electron every window reads back webviewTag false.
  it('G-15: stock Electron never gets webviewTag', () => {
    const choice = selectEngine({ engine: 'stock' })
    expect(choice).toEqual({ engine: 'view', reason: 'stock Electron' })
    expect(webviewTagFor(choice)).toBe(false)
  })
})
