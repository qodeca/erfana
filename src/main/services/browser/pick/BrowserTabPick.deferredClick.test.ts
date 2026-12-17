// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A click that waited for the selection read (#530): the real mouse router,
 * the pick's real selection and click point, and a read that lands a
 * macrotask after the release – long after the pick's own record of the click
 * point expired (`pickPointers.ts`). The confirm must still be for the element
 * under the click, with the menu at the click, not at the outline.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { BrowserMouseRouter, type RoutedMouseInput } from '../input/browserMouseRouter'
import { pickHarness, settle, type PickHarness } from './__test-helpers__/pickHarness'
import { SELECTION_READ_SCRIPT } from './pickSelection'

/** On `button#save` (20–120, 20–50) but outside `span#label` (30–70, 25–45), which the hover outlines. */
const CLICK = { x: 25, y: 22 }

function routed(h: PickHarness): BrowserMouseRouter {
  const router = new BrowserMouseRouter({
    state: () => h.state(),
    dispatch: (event) => h.routing.dispatch(event),
    now: () => h.clock.now(),
    doubleClickMs: 500,
    focusPage: () => undefined,
    selection: () => h.pick.selection,
    clickPoint: () => h.pick.pointers
  })
  // Ahead of the pick's own listener, as in a tab: the router decides before the pick records the event.
  h.contents.prependListener('before-mouse-event', (_event: unknown, mouse: RoutedMouseInput) => router.handle({ preventDefault: () => undefined }, mouse))
  return router
}

/** Selection reads answer only when `land` is called: the read is still running when the click is released. */
function holdReads(h: PickHarness): { land: () => void } {
  const answer = h.contents.executeJavaScriptInIsolatedWorld.bind(h.contents)
  const waiting: Array<() => void> = []
  h.contents.executeJavaScriptInIsolatedWorld = (worldId, scripts) => {
    if (!scripts.some((script) => script.code === SELECTION_READ_SCRIPT)) return answer(worldId, scripts)
    return new Promise((resolve) => waiting.push(() => resolve(h.page.selection)))
  }
  return { land: () => waiting.splice(0).forEach((resolve) => resolve()) }
}

describe('BrowserTabPick – a click decided after the selection read lands (#530)', () => {
  let h: PickHarness
  beforeEach(() => {
    h = pickHarness()
  })

  it('confirms the element under the click and opens the menu at the click, with the selected text', async () => {
    routed(h)
    const reads = holdReads(h)
    h.routing.dispatch({ type: 'pickButton' })
    await settle()
    h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(h.pick.highlight.record?.label).toMatch(/^span#label /)
    h.page.selection = { text: 'Save', rects: [{ x: 20, y: 20, w: 60, h: 12 }] }
    void h.pick.selection.read()
    h.contents.mouse('mouseDown', CLICK.x, CLICK.y)
    h.contents.mouse('mouseUp', CLICK.x, CLICK.y)
    // The read lands a macrotask later: the click point the pick recorded at the release has expired by then.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.events.some((e) => e.kind === 'capturing')).toBe(false)
    reads.land()
    await settle()
    expect(h.pick.capture?.entry.name.id).toBe('save')
    expect(h.pick.capture?.moment.pickPoint).toEqual(CLICK)
    expect(h.pick.capture?.moment.selectedText).toBe('Save')
    const captured = h.events.find((e) => e.kind === 'captured')
    // A pointer confirm: the menu opens at the click (`pickPoint`), not at the outline.
    expect(captured).toMatchObject({ kind: 'captured', pickPoint: CLICK, summary: { selection: 'Save' } })
  })
})
