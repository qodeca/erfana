// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What Select mode has selected, drawn inside the page (owner UAT
 * 2026-12-16): `PickSelected` over a fake in-page mark and a real outline band
 * on a fake surface. The engine reads are mocked – this file is about who
 * draws the mark, and when.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('./pickElement', () => ({ boxInView: vi.fn(), lineBoxesInView: vi.fn(async () => []) }))
vi.mock('./pickPageMark', async (original) => ({ ...(await original<typeof import('./pickPageMark')>()), pagePath: vi.fn() }))

import { createManualClock, type TestClock } from '../../../../shared/clock'
import { OutlineBand } from './pickBand'
import type { PickNode } from './pickCdp'
import { boxInView, lineBoxesInView } from './pickElement'
import type { Box } from './pickGeometry'
import { pagePath, type PageMarkRead } from './pickPageMark'
import { PAGE_RETRY_READS } from './pickSelectedDeps'
import { FOLLOW_MS, PickSelected, REVEAL_MS, TRACK_MS, type PickSelectedDeps } from './pickSelected'

const NODE: PickNode = { sessionKey: '', backendNodeId: 4, frameId: 'F0' }
const OTHER: PickNode = { sessionKey: '', backendNodeId: 5, frameId: 'F0' }
const BOX: Box = { x: 20, y: 100, width: 100, height: 30 }
const PAGE_BUBBLE: Box = { x: 124, y: 72, width: 24, height: 24 }
const IN_PAGE: PageMarkRead = { box: BOX, bubble: PAGE_BUBBLE }
/** A pointer report off the bubble. */
const AWAY = { x: 30, y: 110, globalX: 0, globalY: 0 }

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

interface Rig {
  readonly selected: PickSelected
  readonly band: OutlineBand
  readonly surface: { draw: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }
  readonly mark: { [K in keyof NonNullable<PickSelectedDeps['pageMark']>]: ReturnType<typeof vi.fn> }
  readonly clock: TestClock
  live: boolean
}

function rig(): Rig {
  const surface = { draw: vi.fn(), hide: vi.fn(), destroy: vi.fn() }
  const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 800, height: 600 }, view: { x: 0, y: 0, width: 800, height: 600 }, zoom: 1 }) })
  const mark = {
    show: vi.fn(async () => IN_PAGE as PageMarkRead | null),
    read: vi.fn(async () => IN_PAGE as PageMarkRead | null),
    hover: vi.fn(),
    conceal: vi.fn(async () => IN_PAGE as PageMarkRead | null),
    remove: vi.fn()
  }
  const clock = createManualClock()
  const r: Rig = {
    band,
    surface,
    mark,
    clock,
    live: true,
    selected: new PickSelected({
      reader: {} as PickSelectedDeps['reader'],
      frames: {} as PickSelectedDeps['frames'],
      band,
      clock,
      refreshViewport: async () => undefined,
      line: () => '#7c5cff',
      live: () => r.live,
      outlined: () => null,
      hitAt: async () => null,
      toView: (box) => box,
      viewOrigin: () => ({ x: 0, y: 0 }),
      selection: { arm: vi.fn(), clear: vi.fn() },
      pageMark: mark,
      scale: () => 1
    })
  }
  return r
}

describe('PickSelected – the mark drawn in the page', () => {
  let r: Rig
  beforeEach(() => {
    vi.mocked(boxInView).mockReset().mockResolvedValue(BOX)
    vi.mocked(pagePath).mockReset().mockResolvedValue([1, 0, 2])
    r = rig()
  })

  it('a selected element is drawn by the page, not the band; a press is tested against where the page put the bubble', async () => {
    await r.selected.select(NODE, { x: 30, y: 110 })
    expect(r.mark.show).toHaveBeenCalledWith({ path: [1, 0, 2] }, expect.objectContaining({ scale: 1, line: '#7c5cff' }))
    expect(r.surface.draw).not.toHaveBeenCalled()
    expect(r.band.bubble).toBeNull()
    expect(r.selected.bubbleAt({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe('element')
    expect(r.selected.bubbleAt({ x: 30, y: 110, globalX: 0, globalY: 0 })).toBe('none')
    expect(r.selected.anchor()).toEqual({ x: 124, y: 98 })
  })

  it('the pointer over the bubble changes its colour in the page', async () => {
    await r.selected.select(NODE, { x: 30, y: 110 })
    expect(r.selected.pointer({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe(true)
    expect(r.mark.hover).toHaveBeenLastCalledWith(true)
    expect(r.selected.pointer(null)).toBe(false)
    expect(r.mark.hover).toHaveBeenLastCalledWith(false)
    expect(r.surface.draw).not.toHaveBeenCalled()
  })

  it('the band draws it where the page cannot: a frame or a closed shadow root, no answer, or a box of another size', async () => {
    vi.mocked(pagePath).mockResolvedValueOnce(null)
    await r.selected.select(NODE, { x: 30, y: 110 })
    expect(r.mark.show).not.toHaveBeenCalled()
    expect(r.band.bubble).not.toBeNull()

    r.mark.show.mockResolvedValueOnce(null)
    await r.selected.select(OTHER, { x: 30, y: 110 })
    expect(r.mark.remove).toHaveBeenCalled()
    expect(r.band.bubble).not.toBeNull()

    r.mark.remove.mockClear()
    r.mark.show.mockResolvedValueOnce({ box: { ...BOX, width: 300 }, bubble: PAGE_BUBBLE })
    await r.selected.select(NODE, { x: 30, y: 110 })
    expect(r.mark.remove).toHaveBeenCalled()
    expect(r.band.bubble).not.toBeNull()
  })

  it('follows what the page reads, and places the mark again when the page lost it', async () => {
    await r.selected.select(NODE, { x: 30, y: 110 })
    const moved = { box: { ...BOX, y: 40 }, bubble: { ...PAGE_BUBBLE, y: 12 } }
    r.mark.read.mockResolvedValue(moved)
    r.clock.advance(FOLLOW_MS)
    await settle()
    expect(r.selected.anchor()).toEqual({ x: 124, y: 38 })
    expect(boxInView).toHaveBeenCalledTimes(1)

    r.mark.read.mockResolvedValueOnce(null)
    r.selected.scrolled()
    r.clock.advance(FOLLOW_MS)
    await settle()
    expect(r.mark.show).toHaveBeenCalledTimes(2)
    expect(r.surface.draw).not.toHaveBeenCalled()
  })

  it('on the band the lines are read once, not at every read of a scroll; another size reads them again', async () => {
    vi.mocked(lineBoxesInView).mockReset().mockImplementation(async () => [(await boxInView({} as never, {} as never, NODE))!])
    vi.mocked(pagePath).mockResolvedValue(null)
    await r.selected.select(NODE, { x: 30, y: 110 })
    expect(lineBoxesInView).toHaveBeenCalledTimes(1)

    r.selected.scrolled()
    for (const y of [90, 80, 70]) {
      vi.mocked(boxInView).mockResolvedValue({ ...BOX, y })
      r.clock.advance(TRACK_MS)
      await settle()
    }
    expect(r.selected.onElement({ x: 30, y: 75, globalX: 0, globalY: 0 })).toBe(true)
    expect(lineBoxesInView).toHaveBeenCalledTimes(1)

    vi.mocked(boxInView).mockResolvedValue({ ...BOX, y: 70, width: 60 })
    r.clock.advance(TRACK_MS)
    await settle()
    expect(lineBoxesInView).toHaveBeenCalledTimes(2)
    vi.mocked(lineBoxesInView).mockReset().mockResolvedValue([])
  })

  it('for a capture the mark leaves the page and the band draws it, until the page is live again', async () => {
    await r.selected.select(NODE, { x: 30, y: 110 })
    r.live = false
    await r.selected.conceal()
    expect(r.mark.conceal).toHaveBeenLastCalledWith(true)
    expect(r.band.bubble).not.toBeNull()
    expect(r.selected.anchor()).not.toBeNull()
    // Under the menu: nothing is asked of the page.
    r.clock.advance(REVEAL_MS * 4)
    await settle()
    expect(r.mark.conceal).toHaveBeenCalledTimes(1)
    expect(r.mark.read).not.toHaveBeenCalled()
    r.live = true
    r.clock.advance(REVEAL_MS)
    await settle()
    // Live again: the mark goes back with the pointer's next move (below), not by itself.
    r.selected.pointer(AWAY)
    await settle()
    expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
    expect(r.band.bubble).toBeNull()
    expect(r.selected.bubbleAt({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe('element')
  })

  describe('once the page runs again the mark waits on the band (owner decision 2026-12-18)', () => {
    /** Select, take the mark out for a capture, and let the page run again. */
    async function cancelled(): Promise<void> {
      await r.selected.select(NODE, { x: 30, y: 110 })
      r.live = false
      await r.selected.conceal()
      r.live = true
      r.clock.advance(REVEAL_MS)
      await settle()
    }

    it('nothing is put back into the page by itself: the band draws the mark and follows the element from the engine', async () => {
      await cancelled()
      r.mark.show.mockClear()
      const moved = { ...BOX, y: 40 }
      vi.mocked(boxInView).mockResolvedValue(moved)
      for (let i = 0; i < PAGE_RETRY_READS + 2; i++) {
        r.clock.advance(FOLLOW_MS)
        await settle()
      }
      expect(r.mark.conceal).toHaveBeenCalledTimes(1)
      expect(r.mark.conceal).toHaveBeenLastCalledWith(true)
      expect(r.mark.show).not.toHaveBeenCalled()
      expect(r.mark.read).not.toHaveBeenCalled()
      expect(r.mark.hover).not.toHaveBeenCalled()
      // The element went up 60 px: so did the band's bubble.
      expect(r.band.bubble).toEqual({ ...PAGE_BUBBLE, y: 12 })
      // A press on the bubble is tested against where the band drew it.
      const bubble = r.band.bubble as Box
      expect(r.selected.bubbleAt({ x: bubble.x + 2, y: bubble.y + 2, globalX: 0, globalY: 0 })).toBe('element')
    })

    it('the next pointer move puts it back into the page, and the page is read again from then on', async () => {
      await cancelled()
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenCalledTimes(2)
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
      expect(r.band.bubble).toBeNull()
      // Once only: a second move asks nothing more.
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenCalledTimes(2)
      r.clock.advance(FOLLOW_MS)
      await settle()
      expect(r.mark.read).toHaveBeenCalledTimes(1)
    })

    it('the wheel puts it back at once – on that event, no timer – and its place is read at frame pace', async () => {
      await cancelled()
      r.selected.scrolled()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
      await settle()
      expect(r.band.bubble).toBeNull()
      r.clock.advance(TRACK_MS)
      await settle()
      expect(r.mark.read).toHaveBeenCalledTimes(1)
    })

    it('the pointer leaving the page, or a move while the page is not live, does not end the wait', async () => {
      await cancelled()
      r.selected.pointer(null)
      r.live = false
      r.selected.pointer(AWAY)
      r.selected.scrolled()
      await settle()
      expect(r.mark.conceal).toHaveBeenCalledTimes(1)
      expect(r.band.bubble).not.toBeNull()
      r.live = true
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
    })

    it('a mark the band had to draw (the page could not) waits too once the page runs again, then is tried in the page', async () => {
      r.mark.show.mockResolvedValueOnce(null)
      await r.selected.select(NODE, { x: 30, y: 110 })
      expect(r.band.bubble).not.toBeNull()
      r.live = false
      r.clock.advance(FOLLOW_MS)
      await settle()
      r.live = true
      for (let i = 0; i < PAGE_RETRY_READS + 2; i++) {
        r.clock.advance(FOLLOW_MS)
        await settle()
      }
      expect(r.mark.show).toHaveBeenCalledTimes(1)
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.show).toHaveBeenCalledTimes(2)
      expect(r.band.bubble).toBeNull()
    })

    it('the bubble pressed for the menu, then the pointer off it: the mark goes back into the page in its plain colour', async () => {
      await r.selected.select(NODE, { x: 30, y: 110 })
      expect(r.selected.pointer({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe(true)
      expect(r.mark.hover).toHaveBeenLastCalledWith(true)
      r.live = false
      await r.selected.conceal()
      r.live = true
      r.clock.advance(REVEAL_MS)
      await settle()
      // The move off the bubble ends the wait: the page's bubble kept its hover colour while it was out.
      expect(r.selected.pointer(AWAY)).toBe(false)
      await settle()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
      expect(r.mark.hover).toHaveBeenLastCalledWith(false)
    })

    it('a second capture while the mark is on its way back keeps it on the band: one reveal at a time, and an overtaken one changes nothing', async () => {
      await cancelled()
      // The page answers the move's reveal late (it draws a frame first).
      let revealed: (read: PageMarkRead | null) => void = () => undefined
      r.mark.conceal.mockImplementationOnce(() => new Promise<PageMarkRead | null>((resolve) => (revealed = resolve)))
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
      // A click on the element already selected reads it again; its follow tick comes while the reveal is out.
      await r.selected.select(NODE, { x: 30, y: 110 })
      r.clock.advance(FOLLOW_MS)
      await settle()
      expect(r.mark.conceal).toHaveBeenCalledTimes(2)
      // The bubble opens the menu again: a new capture takes the mark out before the page answered the reveal.
      r.live = false
      r.mark.conceal.mockResolvedValueOnce({ box: BOX, bubble: null })
      await r.selected.conceal()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(true)
      revealed(IN_PAGE)
      await settle()
      // The band still draws the bubble under the menu, and the next pointer move on the live page puts it back.
      expect(r.band.bubble).not.toBeNull()
      expect(r.selected.anchor()).not.toBeNull()
      r.live = true
      r.clock.advance(REVEAL_MS)
      await settle()
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
      expect(r.band.bubble).toBeNull()
      expect(r.selected.bubbleAt({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe('element')
    })

    it('a page that lost the concealed mark gets a new one at the pointer move; Esc while waiting leaves the page alone but for the removal', async () => {
      await cancelled()
      r.mark.conceal.mockResolvedValueOnce(null)
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.show).toHaveBeenCalledTimes(2)
      expect(r.band.bubble).toBeNull()

      r = rig()
      await cancelled()
      expect(r.selected.dismiss()).toBe(true)
      expect(r.mark.remove).toHaveBeenCalledTimes(1)
      expect(r.mark.conceal).toHaveBeenCalledTimes(1)
      expect(r.band.bubble).toBeNull()
      r.selected.pointer(AWAY)
      await settle()
      expect(r.mark.conceal).toHaveBeenCalledTimes(1)
      expect(r.mark.show).toHaveBeenCalledTimes(1)
    })
  })

  it('a capture started while the mark is still on its way into the page takes that mark out too (the key select, then the menu key at once)', async () => {
    let shown: (read: PageMarkRead | null) => void = () => undefined
    r.mark.show.mockImplementationOnce(() => new Promise<PageMarkRead | null>((resolve) => (shown = resolve)))
    const selecting = r.selected.select(NODE, { x: 30, y: 110 })
    await settle()
    expect(r.mark.show).toHaveBeenCalledTimes(1)
    // The capture's conceal overtakes the show: scripts run in the order sent, so this one takes the mark out again.
    r.live = false
    const concealing = r.selected.conceal()
    expect(r.mark.conceal).toHaveBeenCalledWith(true)
    shown(IN_PAGE)
    await Promise.all([selecting, concealing])
    // The band draws the mark under the menu; the page's was never left in the picture.
    expect(r.band.bubble).not.toBeNull()
    expect(r.mark.hover).not.toHaveBeenCalled()
    r.live = true
    r.clock.advance(FOLLOW_MS)
    await settle()
    // It waits on the band for the pointer, as any mark taken out for a capture does.
    expect(r.mark.conceal).toHaveBeenLastCalledWith(true)
    expect(r.band.bubble).not.toBeNull()
    r.selected.pointer(AWAY)
    await settle()
    expect(r.mark.conceal).toHaveBeenLastCalledWith(false)
    expect(r.band.bubble).toBeNull()
  })

  it('a capture started while the mark\'s page path is still being read sends no show: the mark is never put in the page under the menu', async () => {
    let pathRead: (path: number[] | null) => void = () => undefined
    vi.mocked(pagePath).mockImplementationOnce(() => new Promise((resolve) => (pathRead = resolve)))
    const selecting = r.selected.select(NODE, { x: 30, y: 110 })
    await settle()
    expect(pagePath).toHaveBeenCalledTimes(1)
    // The menu key lands while the path is read: nothing is in the page or on its way, so the conceal asks nothing.
    r.live = false
    await r.selected.conceal()
    expect(r.mark.conceal).not.toHaveBeenCalled()
    pathRead([1, 0, 2])
    await selecting
    // No show after the conceal: the capture's element reads would find the mark covering the element.
    expect(r.mark.show).not.toHaveBeenCalled()
    expect(r.band.bubble).not.toBeNull()
  })

  it('with nothing in the page and nothing on its way, a capture asks nothing of the page', async () => {
    await r.selected.conceal()
    expect(r.mark.conceal).not.toHaveBeenCalled()
  })

  it('on a page held for its selection the bubble\'s hover colour is not sent: a paused page answers no script', async () => {
    await r.selected.select(NODE, { x: 30, y: 110 })
    r.live = false
    expect(r.selected.pointer({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe(true)
    expect(r.mark.hover).not.toHaveBeenCalled()
  })

  it('selected words get their bubble in the page too; clearing takes the mark off the page', async () => {
    r.selected.words({ x: 30, y: 200, width: 40, height: 20 })
    await settle()
    expect(r.mark.show).toHaveBeenCalledWith({ words: true }, expect.anything())
    expect(r.band.bubble).toBeNull()
    expect(r.selected.bubbleAt({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe('words')
    expect(r.selected.clear()).toBe(true)
    expect(r.mark.remove).toHaveBeenCalled()
    expect(r.selected.bubbleAt({ x: 130, y: 80, globalX: 0, globalY: 0 })).toBe('none')
  })

  it('a newer selection wins over an older one still being placed', async () => {
    let release: (path: number[]) => void = () => undefined
    vi.mocked(pagePath).mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
    const first = r.selected.select(NODE, { x: 30, y: 110 })
    await settle()
    await r.selected.select(OTHER, { x: 30, y: 110 })
    release([9])
    await first
    expect(r.mark.show).toHaveBeenCalledTimes(1)
    expect(r.mark.show).toHaveBeenCalledWith({ path: [1, 0, 2] }, expect.anything())
    expect(r.selected.target?.node).toBe(OTHER)
  })
})
