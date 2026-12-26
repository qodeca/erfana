// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { readFileAddress } from './fileAddress'

describe('readFileAddress', () => {
  it.each([
    ['/p/a.ts', { path: '/p/a.ts' }, null],
    ['/p/a.ts:12', { path: '/p/a.ts:12' }, { path: '/p/a.ts', line: 12 }],
    ['/p/a.ts:12:5', { path: '/p/a.ts:12:5' }, { path: '/p/a.ts', line: 12, column: 5 }],
    ['/p/a.ts#L7', { path: '/p/a.ts', line: 7 }, null],
    ['/p/a.ts#L7-L9', { path: '/p/a.ts', line: 7 }, null],
    // A # that starts no line stays in the name, as programs print it
    ['/p/c#/a.md', { path: '/p/c#/a.md' }, null],
    ['/p/#L1/a.md', { path: '/p/#L1/a.md' }, null]
  ])('%s', (address, whole, split) => {
    expect(readFileAddress(address)).toEqual({ whole, split })
  })
})
