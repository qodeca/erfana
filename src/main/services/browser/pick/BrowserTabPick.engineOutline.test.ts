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
