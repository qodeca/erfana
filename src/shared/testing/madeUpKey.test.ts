// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { madeUpKey } from './madeUpKey'

describe('madeUpKey', () => {
  it('has the asked length and characters', () => {
    expect(madeUpKey(20)).toBe('0123456789abcdef0123')
    expect(madeUpKey(5, 'sk-', 'ab')).toBe('sk-ababa')
    expect(madeUpKey(0)).toBe('')
  })
})
