// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Cmd+R / Ctrl+R in the preview's own chrome (`previewReloadKey.ts`). */
import { describe, expect, it } from 'vitest'

import { isPreviewReloadKey } from './previewReloadKey'

const press = (init: KeyboardEventInit, type = 'keydown'): KeyboardEvent => new KeyboardEvent(type, { key: 'r', ...init })

describe('isPreviewReloadKey', () => {
  it.each([
    ['Cmd+R on macOS', { metaKey: true }, true],
    ['Cmd+Shift+R on macOS', { metaKey: true, shiftKey: true, key: 'R' }, true],
    ['Ctrl+R elsewhere', { ctrlKey: true }, false],
    ['Ctrl and the R key with a Cyrillic layout', { ctrlKey: true, key: 'к', code: 'KeyR' }, false],
    ['Ctrl+Shift+R elsewhere', { ctrlKey: true, shiftKey: true, key: 'R' }, false]
  ])('takes %s', (_name, init, mac) => {
    expect(isPreviewReloadKey(press(init), mac)).toBe(true)
  })

  it.each([
    ['a plain r', {}, true],
    ['Ctrl+R on macOS', { ctrlKey: true }, true],
    ['the Windows key with R', { metaKey: true }, false],
    ['Cmd+Option+R', { metaKey: true, altKey: true }, true],
    ['Cmd+Ctrl+R', { metaKey: true, ctrlKey: true }, true],
    ['Cmd+E', { metaKey: true, key: 'e' }, true],
    ['Cmd+P on a Dvorak layout, on the key that holds R elsewhere', { metaKey: true, key: 'p', code: 'KeyR' }, true]
  ])('leaves %s alone', (_name, init, mac) => {
    expect(isPreviewReloadKey(press(init), mac)).toBe(false)
  })

  it('ignores the key coming up', () => {
    expect(isPreviewReloadKey(press({ metaKey: true }, 'keyup'), true)).toBe(false)
  })
})
