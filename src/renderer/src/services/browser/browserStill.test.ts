// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import type { StillResponse } from '../../../../shared/ipc/browser-tab-pick-schema'
import { createBrowserStill, type BrowserStillDeps } from './browserStill'

const TAB = 'browser-tab-1'
const PANEL = 'browser-panel-1'
const BITMAP = { data: new Uint8Array(16), width: 2, height: 2 }
const OK: StillResponse = { still: BITMAP.data, width: 2, height: 2 }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => {
    resolve = r
  })
  return { promise, resolve }
}

/** Lets every queued promise job run (a macrotask turn). */
function flush(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/** The promise's value once queued work has run, or `'pending'` – so a request that would wait forever fails fast. */
async function settledWithin<T>(promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([promise, flush().then(() => 'pending' as const)])
}

function setup(over: Partial<BrowserStillDeps> = {}) {
  const log: string[] = []
  let shown: (() => void) | null = null
  const deps: BrowserStillDeps = {
    capture: vi.fn(async () => OK),
    nextFrame: vi.fn(async () => {
      log.push('frame')
    }),
    panelOf: vi.fn(() => ({ panelId: PANEL, live: true })),
    setImage: vi.fn((_tab, image, source) => {
      log.push(image === null ? 'image:none' : `image:${source}`)
    }),
    setCover: vi.fn((_panel, covered) => {
      log.push(`cover:${covered}`)
    }),
    whenShown: vi.fn((_tab, done) => {
      shown = done
      return () => log.push('cancelReturn')
    }),
    ...over
  }
  return { still: createBrowserStill(deps), deps, log, pageBack: () => shown?.() }
}

describe('browserStill', () => {
  it('a <webview> page (in the window\'s document) takes no picture: hold answers false at once and nothing covers the page', async () => {
    const { still, deps, log } = setup({ pageInDocument: () => true })
    expect(await still.hold(TAB, 'suggestions')).toBe(false)
    expect(deps.capture).not.toHaveBeenCalled()
    expect(still.holds(TAB, 'suggestions')).toBe(false)
    expect(log).toEqual([])
  })

  it('forget drops every holder and the picture at once, and throws away a capture still in flight', async () => {
    // The in-flight capture belongs to a second page holder, not one under the pick: a pick's picture that covers
    // the page while a capture is in flight now answers that request (see the reverse-order tests below).
    const pending = deferred<StillResponse>()
    const { still, deps, log } = setup({ capture: vi.fn(() => pending.promise) })
    expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(true)
    still.release(TAB, 'pick')
    const late = still.hold(TAB, 'more')
    expect(deps.capture).toHaveBeenCalledTimes(1)
    still.forget(TAB)
    expect(still.holds(TAB, 'pick')).toBe(false)
    expect(still.holds(TAB, 'width')).toBe(false)
    expect(log.at(-1)).toBe('image:none')
    // The request is answered at once – nothing waits on a capture of a tab that is gone.
    expect(await late).toBe(false)
    pending.resolve(OK)
    await flush()
    expect(log.at(-1)).toBe('image:none')
    // No return to wait for: the tab is gone (the one call is the pick's release, cancelled by forget).
    expect(deps.whenShown).toHaveBeenCalledTimes(1)
  })

  it('forget drops a pick that covers the page together with a holder that shares it', async () => {
    const { still, log } = setup()
    expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(true)
    expect(await still.hold(TAB, 'more')).toBe(true)
    still.forget(TAB)
    expect(still.holds(TAB, 'pick')).toBe(false)
    expect(still.holds(TAB, 'more')).toBe(false)
    expect(log.at(-1)).toBe('image:none')
  })

  it('forget cancels a pending return and drops the picture without waiting for it', async () => {
    const { still, log } = setup()
    await still.hold(TAB, 'width')
    still.release(TAB, 'width')
    still.forget(TAB)
    expect(log.slice(-2)).toEqual(['cancelReturn', 'image:none'])
  })

  it('shows the picture, waits two frames, then covers the page; returns it before dropping the picture', async () => {
    const { still, log, pageBack } = setup()
    expect(await still.hold(TAB, 'width')).toBe(true)
    expect(log).toEqual(['image:page', 'frame', 'frame', 'cover:true'])
    still.release(TAB, 'width')
    expect(log.slice(4)).toEqual(['cover:false'])
    pageBack()
    expect(log.slice(5)).toEqual(['image:none'])
    expect(still.holds(TAB, 'width')).toBe(false)
  })

  it('keeps the picture while another holder holds it', async () => {
    const { still, deps } = setup()
    await still.hold(TAB, 'width')
    await still.hold(TAB, 'suggestions')
    still.release(TAB, 'width')
    expect(deps.setCover).not.toHaveBeenCalledWith(PANEL, false)
    still.release(TAB, 'suggestions')
    expect(deps.setCover).toHaveBeenLastCalledWith(PANEL, false)
    still.release(TAB, 'suggestions')
    still.release('browser-tab-9', 'x')
    // The second holder shared the picture on screen: one cover, one uncover.
    expect(deps.setCover).toHaveBeenCalledTimes(2)
  })

  it('shares a picture that already covers the page: a second holder opens at once and takes no new picture (#506)', async () => {
    // While the pick's picture covers the page its view is out of the window, and Linux draws no frames for it:
    // a new capture would never answer, so the width menu would never open over the pick panel.
    const pending = deferred<StillResponse>()
    const { still, deps, log } = setup({ capture: vi.fn(() => pending.promise) })
    expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(true)
    expect(await still.hold(TAB, 'width')).toBe(true)
    expect(deps.capture).not.toHaveBeenCalled()
    expect(still.holds(TAB, 'width')).toBe(true)
    // The pick's picture stays: the width menu does not replace it.
    expect(log.filter(entry => entry.startsWith('image:'))).toEqual(['image:pick'])
    still.release(TAB, 'width')
    expect(deps.setCover).not.toHaveBeenCalledWith(PANEL, false)
    still.release(TAB, 'pick')
    expect(deps.setCover).toHaveBeenLastCalledWith(PANEL, false)
    // Once uncovered, the next holder takes a fresh picture again.
    const next = still.hold(TAB, 'width')
    expect(deps.capture).toHaveBeenCalledTimes(1)
    pending.resolve(OK)
    expect(await next).toBe(true)
  })

  it('shares a picture still on its way up: a holder that arrives in its two frames takes no new picture', async () => {
    // The Select menu shows as the pick's capture arrives, before its picture covers the page: More opened then
    // took a capture that the cover two frames later left unanswered on Linux, so More never opened.
    const frame = deferred<void>()
    const pending = deferred<StillResponse>()
    const { still, deps, log } = setup({ capture: vi.fn(() => pending.promise), nextFrame: vi.fn(() => frame.promise) })
    const pick = still.showPick(TAB, 'pick', BITMAP)
    const more = still.hold(TAB, 'more')
    expect(deps.capture).not.toHaveBeenCalled()
    frame.resolve()
    expect(await pick).toBe(true)
    expect(await more).toBe(true)
    expect(deps.capture).not.toHaveBeenCalled()
    expect(log.filter(entry => entry.startsWith('image:'))).toEqual(['image:pick'])
    still.release(TAB, 'pick')
    expect(deps.setCover).not.toHaveBeenCalledWith(PANEL, false)
    still.release(TAB, 'more')
    expect(deps.setCover).toHaveBeenLastCalledWith(PANEL, false)
  })

  it('takes its own picture when the one on its way up never covers (its holder let go in the two frames)', async () => {
    const frame = deferred<void>()
    const { still, deps } = setup({ nextFrame: vi.fn(() => frame.promise) })
    const pick = still.showPick(TAB, 'pick', BITMAP)
    const more = still.hold(TAB, 'more')
    still.release(TAB, 'pick')
    frame.resolve()
    expect(await pick).toBe(false)
    expect(await more).toBe(true)
    expect(deps.capture).toHaveBeenCalledTimes(1)
    expect(deps.setImage).toHaveBeenLastCalledWith(TAB, BITMAP, 'page')
    expect(deps.setCover).toHaveBeenLastCalledWith(PANEL, true)
  })

  it('answers false without a picture when the holder lets go while one is on its way up', async () => {
    const frame = deferred<void>()
    const { still, deps } = setup({ nextFrame: vi.fn(() => frame.promise) })
    void still.showPick(TAB, 'pick', BITMAP)
    const more = still.hold(TAB, 'more')
    still.release(TAB, 'more')
    still.release(TAB, 'pick')
    frame.resolve()
    expect(await more).toBe(false)
    expect(deps.capture).not.toHaveBeenCalled()
  })

  describe('reverse order: a capture is in flight when another picture covers the page', () => {
    // The cover takes the page view out of the window; Linux draws no frames for it, so the capture already asked
    // for never answers. Waiting on it left the surface (More, the address suggestions, the page menu) shut.

    it("shares the pick's picture that covers the page instead of waiting on its own capture", async () => {
      const pending = deferred<StillResponse>()
      const { still, deps, log } = setup({ capture: vi.fn(() => pending.promise) })
      const more = still.hold(TAB, 'more')
      expect(deps.capture).toHaveBeenCalledTimes(1)
      expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(true)
      // The capture has not answered (and on Linux never will): the request is answered by the cover.
      expect(await settledWithin(more)).toBe(true)
      expect(still.holds(TAB, 'more')).toBe(true)
      // A late answer changes nothing: the pick's picture stays, the page stays covered once.
      pending.resolve(OK)
      await flush()
      expect(log.filter(entry => entry.startsWith('image:'))).toEqual(['image:pick'])
      expect(log.filter(entry => entry.startsWith('cover:'))).toEqual(['cover:true'])
      still.release(TAB, 'pick')
      expect(deps.setCover).not.toHaveBeenCalledWith(PANEL, false)
      still.release(TAB, 'more')
      expect(deps.setCover).toHaveBeenLastCalledWith(PANEL, false)
    })

    it("shares another page holder's picture when its own capture is the one left unanswered", async () => {
      const never = deferred<StillResponse>()
      const capture = vi.fn<BrowserStillDeps['capture']>().mockReturnValueOnce(never.promise).mockResolvedValueOnce(OK)
      const { still, log } = setup({ capture })
      const suggestions = still.hold(TAB, 'suggestions')
      const more = still.hold(TAB, 'more')
      expect(capture).toHaveBeenCalledTimes(2)
      expect(await more).toBe(true)
      expect(await settledWithin(suggestions)).toBe(true)
      expect(log.filter(entry => entry.startsWith('image:'))).toEqual(['image:page'])
    })

    it('answers false at once when its holder lets go while the capture is in flight', async () => {
      const pending = deferred<StillResponse>()
      const { still, deps } = setup({ capture: vi.fn(() => pending.promise) })
      const held = still.hold(TAB, 'more')
      still.release(TAB, 'more')
      expect(await settledWithin(held)).toBe(false)
      pending.resolve(OK)
      await flush()
      expect(deps.setImage).not.toHaveBeenCalledWith(TAB, BITMAP, 'page')
    })

    it('a holder that let go is not answered by a later cover, and a new hold of the same name takes its own picture', async () => {
      const first = deferred<StillResponse>()
      const capture = vi.fn<BrowserStillDeps['capture']>().mockReturnValueOnce(first.promise).mockResolvedValue(OK)
      const { still } = setup({ capture })
      const old = still.hold(TAB, 'more')
      still.release(TAB, 'more')
      expect(await old).toBe(false)
      expect(await still.hold(TAB, 'more')).toBe(true)
      expect(capture).toHaveBeenCalledTimes(2)
    })
  })

  it('answers false and takes nothing for an Erfana page or an unknown tab', async () => {
    const erfana = setup({ panelOf: () => ({ panelId: PANEL, live: false }) })
    expect(await erfana.still.hold(TAB, 'width')).toBe(false)
    expect(erfana.deps.capture).not.toHaveBeenCalled()
    const unknown = setup({ panelOf: () => null })
    expect(await unknown.still.hold(TAB, 'width')).toBe(false)
    expect(await unknown.still.showPick(TAB, 'pick', BITMAP)).toBe(false)
  })

  it('answers false for a refused or failed capture, without covering', async () => {
    const refused = setup({ capture: async () => ({ error: 'The page is gone' }) })
    expect(await refused.still.hold(TAB, 'width')).toBe(false)
    const failed = setup({ capture: async () => Promise.reject(new Error('ipc')) })
    expect(await failed.still.hold(TAB, 'width')).toBe(false)
    expect(refused.deps.setCover).not.toHaveBeenCalled()
    expect(failed.deps.setImage).not.toHaveBeenCalled()
  })

  it('throws away a capture whose holder let go before it arrived', async () => {
    const pending = deferred<StillResponse>()
    const { still, deps } = setup({ capture: () => pending.promise })
    const held = still.hold(TAB, 'width')
    still.release(TAB, 'width')
    pending.resolve(OK)
    expect(await held).toBe(false)
    expect(deps.setImage).not.toHaveBeenCalledWith(TAB, BITMAP, 'page')
  })

  it('does not cover when the holder lets go during the two frames', async () => {
    const frame = deferred<void>()
    const { still, deps } = setup({ nextFrame: () => frame.promise })
    const shown = still.showPick(TAB, 'pick', BITMAP)
    still.release(TAB, 'pick')
    frame.resolve()
    expect(await shown).toBe(false)
    expect(deps.setCover).not.toHaveBeenCalledWith(PANEL, true)
  })

  it('a new picture cancels a pending return, so the page stays covered', async () => {
    const { still, log } = setup()
    await still.hold(TAB, 'width')
    still.release(TAB, 'width')
    expect(await still.showPick(TAB, 'pick', BITMAP)).toBe(true)
    expect(log).toContain('cancelReturn')
    expect(log.at(-1)).toBe('cover:true')
  })

  it('keeps the picture when a holder arrived before the page came back', async () => {
    const { still, deps, pageBack } = setup()
    await still.hold(TAB, 'width')
    still.release(TAB, 'width')
    // A holder that is still taking its picture: the return must not drop the one shown.
    const slow = deferred<StillResponse>()
    vi.mocked(deps.capture).mockReturnValueOnce(slow.promise)
    const second = still.hold(TAB, 'suggestions')
    pageBack()
    expect(deps.setImage).not.toHaveBeenCalledWith(TAB, null, 'page')
    slow.resolve(OK)
    expect(await second).toBe(true)
  })
})
