// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import type { PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import type { BandMark, OutlineBand } from './pickBand'
import { IDENTITY } from './pickGeometry'
import { PickEngineOutline } from './pickEngineOutline'
import { PAINTED_SCRIPT } from './pickPageMark'
import { selectedMarks } from './pickSelectedMarks'

const LOOK = { scale: 1, line: '#7680ff', body: '#7680ff', hover: '#9aa0ff', ink: '#000000' }
const NODE = { sessionKey: '', backendNodeId: 4, frameId: 'top' }
const MARK: BandMark = { outline: { x: 1, y: 2, width: 3, height: 4 }, anchor: { x: 1, y: 2, width: 3, height: 4 }, after: false, line: '#7680ff', bubble: { body: '#7680ff', ink: '#000000' } }

function rig(patched: boolean) {
  const scripts: string[] = []
  const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async (_world: number, list: Array<{ code: string }>) => (scripts.push(...list.map((s) => s.code)), true)) }
  const sent: Array<{ method: string; params: unknown }> = []
  const engine = new PickEngineOutline({
    call: async (method, params) => {
      sent.push({ method, params })
      if (!patched) throw new Error(`'${method}' wasn't found`)
      return {}
    }
  })
  const marks: Array<BandMark | null> = []
  const band = {
    available: true,
    // Beside the anchor's top-right corner, wherever that is.
    get bubble() {
      const at = marks.at(-1)?.anchor
      return at === undefined ? null : { x: at.x + 5, y: at.y - 20, width: 24, height: 24 }
    },
    mark: (m: BandMark | null) => void marks.push(m)
  } as unknown as OutlineBand
  const surfaces = selectedMarks(contents, (call) => call, band, engine, () => ({ node: NODE, viewPoint: { x: 0, y: 0 } }), {
    reader: { call: async () => ({ quads: [[1, 2, 4, 2, 4, 6, 1, 6]] }) } as unknown as PickReader,
    frames: { toView: async () => IDENTITY } as unknown as PickFrames,
    clock: createManualClock(),
    toView: (box) => box
  })
  return { scripts, sent, marks, surfaces, engine }
}

describe('selectedMarks (engine plan A6)', () => {
  it('with the outline patch the in-page mark never shows – no script reaches the page – and the band draws the bubble without the line', async () => {
    const r = rig(true)
    expect(await r.surfaces.pageMark.show({ path: [0, 1] }, LOOK)).toBeNull()
    expect(r.scripts).toEqual([])
    r.surfaces.band!.mark(MARK)
    expect(r.marks.at(-1)).toEqual({ ...MARK, outline: null })
    expect(r.engine.state.selected?.node).toEqual(NODE)
    r.surfaces.band!.mark(null)
    expect(r.engine.state.selected).toBeNull()
    expect(await r.surfaces.painted()).toBe(true)
    expect(r.scripts).toEqual([])
  })

  it('D9: with the engine’s selected outline drawn, the hold waits for the page’s frames (the outline is in its paint)', async () => {
    const r = rig(true)
    await r.engine.available()
    r.surfaces.band!.mark(MARK)
    await r.surfaces.painted()
    expect(r.scripts).toEqual([PAINTED_SCRIPT])
  })

  it('a band mark drawn before the engine was asked asks it, then draws again without the line', async () => {
    const r = rig(true)
    r.surfaces.band!.mark(MARK)
    expect(r.marks).toEqual([MARK])
    await vi.waitFor(() => expect(r.marks.at(-1)).toEqual({ ...MARK, outline: null }))
  })

  it('under an open menu the bubble is off the band and the engine keeps its line; the latest mark is drawn once it closes', async () => {
    const r = rig(true)
    await r.engine.available()
    r.surfaces.band!.mark(MARK)
    r.surfaces.menu(true)
    expect(r.marks.at(-1)).toBeNull()
    expect(r.engine.state.selected?.node).toEqual(NODE)

    const drawn = r.marks.length
    const moved = { ...MARK, anchor: { ...MARK.anchor, y: 90 } }
    r.surfaces.band!.mark(moved)
    expect(r.marks).toHaveLength(drawn)

    r.surfaces.menu(false)
    expect(r.marks.at(-1)).toEqual({ ...moved, outline: null })
    // Closed already: nothing is drawn again.
    r.surfaces.menu(false)
    expect(r.marks).toHaveLength(drawn + 1)
  })

  it('a moving element has its bubble from the engine; a menu that opens takes it away there too', async () => {
    const r = rig(true)
    await r.engine.available()
    r.surfaces.band!.mark(MARK)
    const box = { ...MARK.anchor, y: 90 }
    r.surfaces.band!.mark({ ...MARK, outline: box, anchor: box })
    await vi.waitFor(() => expect(r.marks.at(-1)?.bubble).toBeNull())
    expect(r.engine.state.selected?.bubble).toMatchObject({ offsetX: 5, offsetY: -20 })
    r.surfaces.menu(true)
    expect(r.marks.at(-1)).toBeNull()
    expect(r.engine.state.selected).toMatchObject({ node: NODE, bubble: null })
  })

  it('a selection that went under the menu is not brought back', async () => {
    const r = rig(true)
    await r.engine.available()
    r.surfaces.band!.mark(MARK)
    r.surfaces.menu(true)
    r.surfaces.band!.mark(null)
    r.surfaces.menu(false)
    expect(r.marks.at(-1)).toBeNull()
    expect(r.engine.state.selected).toBeNull()
  })

  it('without the patch the in-page mark shows and the band keeps the line (the fallback)', async () => {
    const r = rig(false)
    await r.surfaces.pageMark.show({ path: [0, 1] }, LOOK)
    expect(r.scripts.some((code) => code.includes('.show('))).toBe(true)
    r.surfaces.band!.mark(MARK)
    await Promise.resolve()
    expect(r.marks.every((m) => m === MARK)).toBe(true)
    expect(r.sent.map((s) => s.method)).toEqual(['Overlay.clearPersistentOutlines'])
  })
})
