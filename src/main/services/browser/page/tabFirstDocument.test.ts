// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * TabFirstDocument (#499 probe P1): a superseded prime never loads its page,
 * and a later load that goes straight to the page ends the priming, so the
 * tab stops ignoring `did-stop-loading` and the blank document's address.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { FakeContents } from '../__test-helpers__/fakeBrowserView'
import { WEBVIEW_SRC_PREFIX } from '../webview/attachTickets'
import { PRIME_TIMEOUT_MS, PRIME_URL, TabFirstDocument, type TabFirstDocumentDeps } from './tabFirstDocument'

function setup() {
  let finishBlank: () => void = () => undefined
  let blankFirst = true
  const contents = {
    loadURL: vi.fn((url: string) => (url === PRIME_URL ? new Promise<void>((resolve) => (finishBlank = resolve)) : Promise.resolve())),
    isDestroyed: () => false,
    once: vi.fn(),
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

  // The blank document could commit after the page asked for, and stay: the tab showed nothing. And an empty tab let
  // Select mode start on it.
  describe('while the guest still loads the blank document it starts on (the <webview> host)', () => {
    const starting = () => {
      let settle: () => void = () => undefined
      const contents = {
        loadURL: vi.fn(async () => undefined),
        isDestroyed: () => false,
        once: vi.fn((_event: string, listener: () => void) => (settle = listener)),
        navigationHistory: { getAllEntries: () => [], getActiveIndex: () => 0, removeEntryAtIndex: vi.fn() }
      }
      const deviceMode = { needsBlankFirst: () => false, primeFirstDocument: async () => undefined }
      const first = new TabFirstDocument({ contents, deviceMode, isClosed: () => false, startsBlank: true })
      return { first, settle: () => settle() }
    }

    it('the blank document is no page, until it has loaded', async () => {
      const { first, settle } = starting()
      expect(first.isPriming).toBe(true)
      expect(first.isPrime(PRIME_URL)).toBe(true)
      expect(first.isPrime('https://a.test/')).toBe(false)
      settle()
      // The event's other listeners still see it as no page's.
      expect(first.isPriming).toBe(true)
      await vi.waitFor(() => expect(first.isPriming).toBe(false))
      expect(first.isPrime(PRIME_URL)).toBe(false)
    })

    it('the tab is untouched until a page is asked for, also after the blank document has loaded', async () => {
      const { first, settle } = starting()
      expect(first.isUntouched).toBe(true)
      settle()
      await vi.waitFor(() => expect(first.isPriming).toBe(false))
      expect(first.isUntouched).toBe(true)
      first.load('https://a.test/', () => undefined)
      expect(first.isUntouched).toBe(false)
    })

    it('a page waits for it, and only the last one asked for loads', async () => {
      const { first, settle } = starting()
      const loaded: string[] = []
      first.load('https://a.test/', (url) => loaded.push(url))
      first.load('https://b.test/', (url) => loaded.push(url))
      await Promise.resolve()
      expect(loaded).toEqual([])
      settle()
      await vi.waitFor(() => expect(loaded).toEqual(['https://b.test/']))
    })

    it('a blank document that never settles holds the page no longer than the limit', async () => {
      vi.useFakeTimers()
      try {
        const { first } = starting()
        const loaded: string[] = []
        first.load('https://a.test/', (url) => loaded.push(url))
        await vi.advanceTimersByTimeAsync(PRIME_TIMEOUT_MS)
        expect(loaded).toEqual(['https://a.test/'])
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('a tab whose guest starts on a blank document (the <webview> host)', () => {
    const deviceMode = { needsBlankFirst: () => false, primeFirstDocument: async () => undefined }
    const setHistory = (contents: FakeContents, urls: string[]): void => {
      contents.entries = urls.map((url) => ({ url }))
      contents.index = urls.length - 1
    }
    const withHistory = (...urls: string[]) => {
      const contents = new FakeContents()
      setHistory(contents, urls)
      return { contents, first: new TabFirstDocument({ contents: contents as unknown as TabFirstDocumentDeps['contents'], deviceMode, isClosed: () => false }) }
    }
    const urls = (contents: FakeContents): string[] => contents.navigationHistory.getAllEntries().map((entry) => entry.url)

    it.each([['about:blank'], [`${WEBVIEW_SRC_PREFIX}0f0e0d0c-0000-4000-8000-000000000000`]])('the first page has no earlier page: %s leaves the history', (blank) => {
      const { contents, first } = withHistory(blank, 'https://a.test/')
      expect(contents.navigationHistory.canGoBack()).toBe(true)
      first.committed()
      expect(urls(contents)).toEqual(['https://a.test/'])
      expect(contents.navigationHistory.canGoBack()).toBe(false)
    })

    it('a first load that never committed leaves the blank document to the next page', () => {
      const { contents, first } = withHistory('about:blank')
      first.committed()
      setHistory(contents, ['about:blank', 'https://b.test/'])
      first.committed()
      expect(urls(contents)).toEqual(['https://b.test/'])
    })

    it('a blank page the user opened later stays in the history', () => {
      const { contents, first } = withHistory('about:blank', 'https://a.test/')
      first.committed()
      setHistory(contents, ['https://a.test/', 'about:blank', 'https://b.test/'])
      first.committed()
      expect(urls(contents)).toEqual(['https://a.test/', 'about:blank', 'https://b.test/'])
    })
  })
})
