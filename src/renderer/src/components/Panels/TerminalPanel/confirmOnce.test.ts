// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { createConfirmOnce } from './confirmOnce'

describe('createConfirmOnce', () => {
  it('asks again after a refusal, and never again after an acceptance', () => {
    const ask = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
    const accepted = createConfirmOnce(ask)
    expect([accepted('a'), accepted('b'), accepted('c')]).toEqual([false, true, true])
    expect(ask.mock.calls).toEqual([['a'], ['b']])
  })

  it('keeps separate questions apart', () => {
    createConfirmOnce(() => true)('a')
    const ask = vi.fn(() => false)
    expect(createConfirmOnce(ask)('a')).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
  })
})
