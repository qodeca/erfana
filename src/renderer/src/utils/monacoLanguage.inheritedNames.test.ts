// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** File names that are also names every JavaScript object inherits. */
import { describe, expect, it } from 'vitest'
import { getMonacoLanguage } from './monacoLanguage'

describe('getMonacoLanguage – names an object inherits', () => {
  it.each(['constructor', '/p/toString', 'x.constructor', 'x.__proto__', '__proto__', 'x.hasOwnProperty'])('%s is plain text', (path) => {
    expect(getMonacoLanguage(path)).toBe('plaintext')
  })

  it('a known extension still wins for such a name', () => {
    expect(getMonacoLanguage('constructor.ts')).toBe('typescript')
  })
})
