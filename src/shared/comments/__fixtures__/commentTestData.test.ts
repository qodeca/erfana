// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `byteDifference` stands in for `toEqual` on byte arrays in the property
 * suites, so it must fail every case `toEqual` would: a changed byte at
 * either end or in the middle, and any difference in length.
 */
import { describe, expect, it } from 'vitest'
import { byteDifference } from './commentTestData'

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values)

describe('byteDifference', () => {
  it('is undefined for the same bytes, empty ones included', () => {
    expect(byteDifference(bytes(), bytes())).toBeUndefined()
    expect(byteDifference(bytes(7), bytes(7))).toBeUndefined()
    expect(byteDifference(bytes(1, 2, 3), Uint8Array.from([1, 2, 3]))).toBeUndefined()
  })

  it.each([
    ['the first byte', bytes(9, 2, 3), bytes(1, 2, 3), 0],
    ['a middle byte', bytes(1, 9, 3), bytes(1, 2, 3), 1],
    ['the last byte', bytes(1, 2, 9), bytes(1, 2, 3), 2]
  ])('names %s when it differs', (_, actual, expected, at) => {
    expect(byteDifference(actual, expected)).toContain(`first difference at byte ${at}:`)
  })

  it('reports a length difference, the longer array on either side', () => {
    expect(byteDifference(bytes(1, 2), bytes(1, 2, 3))).toContain('lengths 2 and 3, first difference at byte 2')
    expect(byteDifference(bytes(1, 2, 3), bytes(1, 2))).toContain('lengths 3 and 2, first difference at byte 2')
    expect(byteDifference(bytes(), bytes(0))).toContain('lengths 0 and 1')
  })

  it('shows the bytes around the first difference only', () => {
    const expected = Uint8Array.from({ length: 100 }, (_, i) => i)
    const actual = Uint8Array.from(expected)
    actual[50] = 255
    expect(byteDifference(actual, expected)).toBe(
      'lengths 100 and 100, first difference at byte 50: ' +
        'actual [42 43 44 45 46 47 48 49 255 51 52 53 54 55 56 57], ' +
        'expected [42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57]'
    )
  })
})
