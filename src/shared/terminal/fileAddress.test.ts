// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { MAX_PRINTED_READINGS, readFileAddress, readPrintedFileAddress } from './fileAddress'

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

describe('readPrintedFileAddress', () => {
  it.each([
    ['/p/a.md', [{ path: '/p/a.md' }]],
    ['/p/a.ts:12', [{ path: '/p/a.ts:12' }, { path: '/p/a.ts', line: 12 }]],
    ['/p/a.html#summary', [{ path: '/p/a.html#summary' }, { path: '/p/a.html' }]],
    ['/p/a.html?v=2', [{ path: '/p/a.html?v=2' }, { path: '/p/a.html' }]],
    ['/p/a.html?v=2#L7', [{ path: '/p/a.html?v=2', line: 7 }, { path: '/p/a.html', line: 7 }]],
    ['/p/a.html#/route', [{ path: '/p/a.html#/route' }, { path: '/p/a.html' }]],
    ['/p/a.ts:12#part', [{ path: '/p/a.ts:12#part' }, { path: '/p/a.ts:12' }, { path: '/p/a.ts', line: 12 }]],
    ['/p/c#.md:3', [{ path: '/p/c#.md:3' }, { path: '/p/c#.md', line: 3 }, { path: '/p/c' }]]
  ])('%s', (address, readings) => {
    expect(readPrintedFileAddress(address)).toEqual(readings)
  })

  it('never gives more readings than it says', () => {
    expect(readPrintedFileAddress('/p/a:1#b:2')).toHaveLength(MAX_PRINTED_READINGS)
  })
})
