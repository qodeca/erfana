// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode on an engine with the outline patch (engine plan A6, `pickEngineOutline.ts`): the hover and the
 * selected line are the engine's persistent outlines, nothing goes into the page, the band draws only the "…"
 * bubble, a capture hides the outlines until its menu closes, and Select mode's end clears them. The same rig
 * on stock Electron (the fake's default: "method not found") keeps the band and the in-page mark – the control.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { settle } from './__test-helpers__/pickHarness'
import { BUTTON_BUBBLE as BUBBLE, click, ON_BUTTON, selectModeOn, selectRig as rig, type SelectRig as Rig } from './__test-helpers__/selectRig'
import { TRACK_MS } from './pickSelected'
import { PAGE_MARK_GLOBAL } from './pickPageMarkScript'

const ON_BUBBLE = { x: 130, y: 60 }

/** Answer the three outline commands, as an engine with fix 4 does; `hidden` records what each hide saw. */
function patchEngine(r: Rig, onHidden: (hidden: boolean) => void = () => undefined): void {
  const cdp = r.h.page.cdp
  cdp.handle('Overlay.clearPersistentOutlines', () => ({}))
  cdp.handle('Overlay.setPersistentOutline', () => ({}))
  cdp.handle('Overlay.setPersistentOutlinesHidden', (params) => {
    onHidden(params.hidden === true)
    return {}
  })
}

const outlineCalls = (r: Rig) =>
  r.h.page.cdp.sent.filter((c) => c.method.includes('PersistentOutline')).map((c) => ({ method: c.method, params: c.params ?? null }))

/** The in-page mark's show scripts sent to the page. */
const pageMarkShows = (r: Rig): number => r.h.contents.scripts.filter((s) => s.code.includes(PAGE_MARK_GLOBAL) && s.code.includes('.show(')).length

describe('BrowserTabPick on an engine with the outline patch (engine plan A6)', () => {
  let r: Rig
  let hiddenAtCaptures: Array<{ hidden: boolean; captures: number }>
  beforeEach(async () => {
    r = rig()
    hiddenAtCaptures = []
    patchEngine(r, (hidden) => hiddenAtCaptures.push({ hidden, captures: r.h.contents.captures }))
    await selectModeOn(r.h)
  })

  it('the hover is the engine’s `hover` outline on the hit node – no band strips, no highlightQuad', async () => {
    r.h.contents.mouse('mouseMove', ON_BUTTON.x, ON_BUTTON.y)
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^button#save /)
    expect(outlineCalls(r)).toContainEqual({
      method: 'Overlay.setPersistentOutline',
      params: { outlineId: 'hover', backendNodeId: 4, style: { color: { r: 0x76, g: 0x80, b: 0xff, a: 1 }, width: 2 } }
    })
    expect(r.h.page.cdp.calls('Overlay.highlightQuad')).toEqual([])
    expect(r.band.state).toBeNull()
    expect(r.h.pick.highlight.engine?.state.hover?.node.backendNodeId).toBe(4)
  })

  it('a click selects: the `selected` outline is the engine’s, nothing goes into the page, and the band draws only the bubble', async () => {
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
    expect(outlineCalls(r)).toContainEqual(expect.objectContaining({ method: 'Overlay.setPersistentOutline', params: expect.objectContaining({ outlineId: 'selected', backendNodeId: 4 }) }))
    expect(pageMarkShows(r)).toBe(0)
    expect(r.band.bubble).toEqual(BUBBLE)
    // The band's mark holds the bubble's four strips (body and three dots) and no line around the element.
    expect(r.draws.at(-1)).toHaveLength(4)
    expect(r.h.pick.highlight.engine?.state.selected?.node.backendNodeId).toBe(4)
  })

  it('the arrows move the engine’s `selected` outline (the keyboard path)', async () => {
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    await click(r.h, { x: 35, y: 30 })
    expect(r.h.pick.highlight.engine?.state.selected?.node.backendNodeId).toBe(5)
    r.h.pick.refine('parent')
    await settle()
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
    expect(r.h.pick.highlight.engine?.state.selected?.node.backendNodeId).toBe(4)
    const sets = outlineCalls(r).filter((c) => c.method === 'Overlay.setPersistentOutline' && (c.params as { outlineId: string }).outlineId === 'selected')
    expect(sets.map((c) => (c.params as { backendNodeId: number }).backendNodeId)).toEqual([5, 4])
  })

  it('a capture hides the outlines before its screenshot, keeps them hidden under the menu, and shows them again once the menu closes', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error('no capture')
    expect(hiddenAtCaptures[0]).toEqual({ hidden: true, captures: 0 })
    expect(r.h.contents.captures).toBeGreaterThan(0)
    expect(r.h.pick.highlight.engine?.state.hidden).toBe(true)
    // A hover under the menu does not paint them again.
    r.h.contents.mouse('mouseMove', ON_BUTTON.x, ON_BUTTON.y)
    await settle()
    expect(r.h.pick.highlight.engine?.state.hidden).toBe(true)
    expect(r.h.pick.close(captured.captureId, 'esc')).toBe(true)
    await settle()
    expect(r.h.pick.highlight.engine?.state.hidden).toBe(false)
    expect(hiddenAtCaptures.at(-1)?.hidden).toBe(false)
  })

  it('Select mode’s end clears every outline and lifts the hiding before the pick domains go off', async () => {
    await click(r.h, ON_BUTTON)
    const cdp = r.h.page.cdp
    let disabledAtClear = -1
    cdp.handle('Overlay.clearPersistentOutlines', (params) => {
      if (params.outlineId === undefined) disabledAtClear = cdp.disabled
      return {}
    })
    r.h.routing.dispatch({ type: 'pickButton' })
    await settle()
    expect(r.h.pick.isActive).toBe(false)
    expect(disabledAtClear).toBe(0)
    expect(cdp.disabled).toBeGreaterThan(0)
    expect(r.h.pick.highlight.engine?.state).toMatchObject({ hover: null, selected: null, hidden: false })
    expect(r.band.bubble).toBeNull()
  })
})

describe('the page scrolls under a selected element', () => {
  it('the engine paints the bubble with the page until it rests, and a press on it still opens the menu', async () => {
    const r = rig()
    patchEngine(r)
    await selectModeOn(r.h)
    // Room above it, so the bubble keeps its corner.
    r.h.page.add({ id: 41, tag: 'div', parent: 2, attrs: { id: 'low' }, box: [400, 400, 100, 40] })
    await click(r.h, { x: 420, y: 410 })
    const rested = r.band.bubble!
    const selected = () => r.h.pick.highlight.engine?.state.selected
    expect(selected()?.bubble).toBeNull()

    vi.spyOn(r.h.contents, 'executeJavaScriptInIsolatedWorld').mockResolvedValue(true) // the page draws its frames
    r.h.contents.scroll('gestureScrollUpdate')
    await settle() // the page held for the selection runs again
    r.h.page.add({ id: 41, tag: 'div', parent: 2, attrs: { id: 'low' }, box: [400, 340, 100, 40] })
    r.h.clock.advance(TRACK_MS)
    await settle()
    expect(selected()?.bubble).toMatchObject({ offsetX: rested.x - 400, offsetY: rested.y - 400 })
    expect(r.draws.at(-1)).toEqual([])
    expect(r.band.bubble).toEqual({ ...rested, y: rested.y - 60 })

    await click(r.h, { x: rested.x + 6, y: rested.y - 60 + 6 })
    expect(r.h.events.find((e) => e.kind === 'captured')).toMatchObject({ summary: { name: expect.stringMatching(/^div#low/) } })
  })
})

describe('the menu is open over a live page (the <webview> engine)', () => {
  let r: Rig
  const engine = () => r.h.pick.highlight.engine?.state
  const openMenu = async (): Promise<string> => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error('no capture')
    return captured.captureId
  }
  beforeEach(async () => {
    r = rig({ heldInPage: true })
    patchEngine(r)
    await selectModeOn(r.h)
  })

  it('the engine paints the element’s line again after the picture; the band, a window above the menu, draws no line', async () => {
    let hiddenAtPicture: boolean | undefined
    const take = r.h.contents.capturePage.bind(r.h.contents)
    vi.spyOn(r.h.contents, 'capturePage').mockImplementation(() => {
      hiddenAtPicture ??= engine()?.hidden
      return take()
    })
    await openMenu()
    expect(hiddenAtPicture).toBe(true)
    expect(engine()).toMatchObject({ hidden: false, hover: { node: { backendNodeId: 4 } } })
    expect(r.band.state).toBeNull()
  })

  it('the bubble stays while the menu is open: the page draws it where the band had it, and the closed menu gives it back', async () => {
    const id = await openMenu()
    // From the button's corner (20, 20) to where the band drew it.
    expect(engine()?.hover?.bubble).toMatchObject({ offsetX: BUBBLE.x - 20, offsetY: BUBBLE.y - 20, size: BUBBLE.width })
    expect(r.band.bubble).toBeNull()
    // The menu still opened just below it: its place was read first.
    const captured = r.h.events.find((e) => e.kind === 'captured')
    expect(captured).toMatchObject({ pickPoint: { x: BUBBLE.x } })

    r.h.pick.close(id, 'esc')
    await settle()
    expect(r.band.bubble).toEqual(BUBBLE)
    expect(engine()?.selected?.node.backendNodeId).toBe(4)
    expect(engine()?.hover?.bubble ?? null).toBeNull()
  })

  it('an engine that cannot draw it leaves the bubble on the band', async () => {
    r.h.page.cdp.handle('Overlay.setPersistentOutline', () => {
      throw new Error('refused')
    })
    await openMenu()
    expect(r.band.bubble).toEqual(BUBBLE)
  })

  it('a scroll under the open menu asks the page nothing: a paused page would never answer', async () => {
    await openMenu()
    vi.spyOn(r.h.pick.selection, 'text', 'get').mockReturnValue('selected words')
    const read = vi.spyOn(r.h.pick.selection, 'read')
    r.h.contents.scroll('gestureScrollUpdate')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('BrowserTabPick on stock Electron (no outline patch): the fallback', () => {
  it('asks once, then keeps the band for the hover and the in-page mark for the selection', async () => {
    const r = rig()
    await selectModeOn(r.h)
    r.h.contents.mouse('mouseMove', ON_BUTTON.x, ON_BUTTON.y)
    await settle()
    expect(r.band.state?.strips.some((s) => s.tone === 'fill')).toBe(true)
    await click(r.h, ON_BUTTON)
    // The band draws the selected element's line itself: four line strips beside the bubble's four.
    expect(r.draws.at(-1)!.length).toBeGreaterThan(4)
    expect(r.h.pick.highlight.engine?.state.support).toBe('missing')
    expect(r.h.page.cdp.sent.filter((c) => c.method.includes('PersistentOutline')).map((c) => c.method)).toEqual(['Overlay.clearPersistentOutlines'])
  })
})
