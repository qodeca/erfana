// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for PreviewFindController (Issue #74, work item 35).
 *
 * Covers the `finalUpdate`-only forwarding of design §1.4, the exact
 * findInPage options shape, and the zero-count-before-stopFindInPage ordering.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'

import {
  CARET_DROP_TIMEOUT_MS,
  createPreviewFindController,
  type FoundInPageResult,
  type PreviewFindContents,
  type PreviewFindCount
} from './PreviewFindController'

interface WcMock extends PreviewFindContents {
  findInPage: Mock
  stopFindInPage: Mock
  on: Mock
  off: Mock
}

function makeHarness(): {
  wc: WcMock
  onCount: Mock
  emit: (result: FoundInPageResult) => void
} {
  let listener: ((event: unknown, result: FoundInPageResult) => void) | undefined
  const wc: WcMock = {
    findInPage: vi.fn(() => 1),
    stopFindInPage: vi.fn(),
    on: vi.fn((_event, l: (event: unknown, result: FoundInPageResult) => void) => {
      listener = l
    }),
    off: vi.fn((_event, l: (event: unknown, result: FoundInPageResult) => void) => {
      if (listener === l) {
        listener = undefined
      }
    })
  }
  const onCount = vi.fn<(count: PreviewFindCount) => void>()
  return {
    wc,
    onCount,
    emit: (result) => listener?.({}, result)
  }
}

describe('PreviewFindController', () => {
  let harness: ReturnType<typeof makeHarness>

  beforeEach(() => {
    harness = makeHarness()
  })

  it('forwards ONLY the finalUpdate:true result', () => {
    const { wc, onCount, emit } = harness
    createPreviewFindController(wc, onCount)

    emit({ requestId: 1, activeMatchOrdinal: 1, matches: 3, finalUpdate: false })
    expect(onCount).not.toHaveBeenCalled()

    emit({ requestId: 1, activeMatchOrdinal: 2, matches: 5, finalUpdate: true })
    expect(onCount).toHaveBeenCalledTimes(1)
    expect(onCount).toHaveBeenCalledWith({ total: 5, activeOrdinal: 2 })
  })

  it('passes exactly {forward, findNext, matchCase} to findInPage', () => {
    const { wc, onCount } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.find('needle', { forward: true, findNext: false, matchCase: true })

    expect(wc.findInPage).toHaveBeenCalledTimes(1)
    const [text, options] = wc.findInPage.mock.calls[0]
    expect(text).toBe('needle')
    expect(Object.keys(options as object).sort()).toEqual(['findNext', 'forward', 'matchCase'])
  })

  // Electron's `findNext` means "begin a new find session" (`FindInPageOptions`):
  // true for a query's first request, false for a step to the next match. Ours
  // means "step within the current session", so it is inverted at this
  // boundary. Passed through unchanged, a fresh query was a step in a session
  // that did not exist, and Chromium reported no matches (#124, WI-25).
  it('starts a new Chromium find session for a fresh query', () => {
    const { wc, onCount } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.find('needle', { forward: true, findNext: false, matchCase: true })

    expect(wc.findInPage).toHaveBeenCalledWith('needle', {
      forward: true,
      findNext: true,
      matchCase: true
    })
  })

  it('steps within the current Chromium find session for next and previous', () => {
    const { wc, onCount } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.find('needle', { forward: false, findNext: true, matchCase: false })

    expect(wc.findInPage).toHaveBeenCalledWith('needle', {
      forward: false,
      findNext: false,
      matchCase: false
    })
  })

  it('clearHighlights pushes a zero count BEFORE stopFindInPage(clearSelection)', () => {
    const { wc, onCount } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.clearHighlights()

    expect(onCount).toHaveBeenCalledWith({ total: 0, activeOrdinal: 0 })
    expect(wc.stopFindInPage).toHaveBeenCalledWith('clearSelection')
    // Order: the zero count must be emitted before the selection is cleared.
    const countOrder = onCount.mock.invocationCallOrder[0]
    const stopOrder = wc.stopFindInPage.mock.invocationCallOrder[0]
    expect(countOrder).toBeLessThan(stopOrder)
  })

  it('treats an empty search as a clear (no findInPage throw path)', () => {
    const { wc, onCount } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.find('', { forward: true, findNext: false, matchCase: false })

    expect(wc.findInPage).not.toHaveBeenCalled()
    expect(onCount).toHaveBeenCalledWith({ total: 0, activeOrdinal: 0 })
    expect(wc.stopFindInPage).toHaveBeenCalledWith('clearSelection')
  })

  it('dispose() detaches the found-in-page listener and stops forwarding', () => {
    const { wc, onCount, emit } = harness
    const controller = createPreviewFindController(wc, onCount)

    controller.dispose()
    expect(wc.off).toHaveBeenCalledTimes(1)

    // Listener detached — a late event reaches no one.
    emit({ requestId: 1, activeMatchOrdinal: 1, matches: 1, finalUpdate: true })
    expect(onCount).not.toHaveBeenCalled()
  })
})

/**
 * A new find starts at the page's caret, so the page drops it first. The page
 * answers when it can; what happens meanwhile must not lose or repeat a find.
 */
describe('PreviewFindController – a new query waits for the caret to go', () => {
  const NEW = { forward: true, findNext: false, matchCase: false }
  const STEP = { ...NEW, findNext: true }

  function setup() {
    const { wc, onCount } = makeHarness()
    const answers: { resolve: () => void; reject: () => void }[] = []
    const drop = vi.fn(
      (_worldId: number, _scripts: { code: string }[]) =>
        new Promise<unknown>((resolve, reject) => answers.push({ resolve: () => resolve(null), reject: () => reject(new Error('gone')) }))
    )
    wc.executeJavaScriptInIsolatedWorld = drop
    const controller = createPreviewFindController(wc, onCount)
    /** Every find sent to Chromium: the text, and whether it began a session. */
    const sent = () => wc.findInPage.mock.calls.map(([text, options]) => [text, (options as { findNext: boolean }).findNext])
    return { wc, controller, drop, answers, sent }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('drops the selection in a world of its own, and finds only after that', async () => {
    const { controller, drop, answers, sent } = setup()
    controller.find('needle', NEW)

    const [worldId, scripts] = drop.mock.calls[0]
    expect(worldId).toBeGreaterThan(0) // 0 is the page's own world
    expect(scripts[0].code).toContain('removeAllRanges')
    expect(sent()).toEqual([])

    answers[0].resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual([['needle', true]])
  })

  it('finds all the same when the page cannot answer', async () => {
    const { controller, answers, sent } = setup()
    controller.find('needle', NEW)
    answers[0].reject()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual([['needle', true]])
  })

  it('a busy page holds the find only for the time limit, and its late answer finds nothing again', async () => {
    const { controller, answers, sent } = setup()
    controller.find('needle', NEW)
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS - 1)
    expect(sent()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent()).toEqual([['needle', true]])

    answers[0].resolve()
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS)
    expect(sent()).toHaveLength(1)
  })

  it('a step while it waits starts the query first, once', async () => {
    const { controller, answers, sent } = setup()
    controller.find('needle', NEW)
    controller.find('needle', STEP)
    expect(sent()).toEqual([['needle', true], ['needle', false]])

    answers[0].resolve()
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS)
    expect(sent()).toHaveLength(2)
  })

  it('a newer query replaces the one that waits, with a full time limit of its own', async () => {
    const { controller, answers, sent } = setup()
    controller.find('ne', NEW)
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS - 1)
    controller.find('needle', NEW)
    answers[0].resolve()
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS - 1)
    expect(sent()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent()).toEqual([['needle', true]])
  })

  it.each([
    ['closing the find bar', 'clearHighlights'],
    ['closing the tab', 'dispose']
  ] as const)('%s while it waits finds nothing, and leaves no timer', async (_label, close) => {
    const { controller, answers, sent } = setup()
    controller.find('needle', NEW)
    controller[close]()
    expect(vi.getTimerCount()).toBe(0)
    answers[0].resolve()
    await vi.advanceTimersByTimeAsync(CARET_DROP_TIMEOUT_MS)
    expect(sent()).toEqual([])
  })
})
