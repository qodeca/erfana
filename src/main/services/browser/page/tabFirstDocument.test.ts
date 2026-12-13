// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TabFirstDocument (#499 probe P1): a superseded prime never loads its page,
 * and a later load that goes straight to the page ends the priming, so the
 * tab stops ignoring `did-stop-loading` and the blank document's address.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { PRIME_URL, TabFirstDocument } from './tabFirstDocument'

function setup() {
  let finishBlank: () => void = () => undefined
  let blankFirst = true
  const contents = {
    loadURL: vi.fn((url: string) => (url === PRIME_URL ? new Promise<void>((resolve) => (finishBlank = resolve)) : Promise.resolve())),
    isDestroyed: () => false,
    navigationHistory: { getAllEntries: () => [], getActiveIndex: () => 0, removeEntryAtIndex: vi.fn() }
  }
  const deviceMode = { needsBlankFirst: () => blankFirst, primeFirstDocument: vi.fn(async () => undefined) }
  const first = new TabFirstDocument({ contents, deviceMode, isClosed: () => false })
  return { first, contents, finishBlank: () => finishBlank(), setBlankFirst: (v: boolean) => (blankFirst = v) }
}

describe('TabFirstDocument', () => {
  it('a later load on the direct path ends the priming, and the superseded prime loads nothing', async () => {
    const h = setup()
    const loaded: string[] = []
    h.first.load('https://a.test/', (url) => loaded.push(url))
    await Promise.resolve()
    expect(h.first.isPriming).toBe(true)
    expect(h.first.isPrime(PRIME_URL)).toBe(true)
    h.setBlankFirst(false)
    h.first.load('https://b.test/', (url) => loaded.push(url))
    expect(h.first.isPriming).toBe(false)
    expect(h.first.isPrime(PRIME_URL)).toBe(false)
    h.finishBlank()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.first.isPriming).toBe(false)
    expect(loaded).toEqual(['https://b.test/'])
  })

  it('primes, then loads the page once the blank document and the device values are in', async () => {
    const h = setup()
    const loaded: string[] = []
    h.first.load('https://a.test/', (url) => loaded.push(url))
    h.finishBlank()
    await vi.waitFor(() => expect(loaded).toEqual(['https://a.test/']))
    expect(h.first.isPriming).toBe(false)
  })
})
