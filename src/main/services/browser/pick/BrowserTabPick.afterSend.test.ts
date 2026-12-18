// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A key confirm right after a send (#530, browser-send-keys "a send empties it"): the send's close can reach the
 * routing after the pointer's new hover, and clears the routing's "highlighted" flag while the hover still holds
 * the element. The routing answers Enter with a seed; the seed must tell it the element is hovered again, so the
 * confirm captures – before the fix it answered with another seed, without end, and no menu ever opened.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { pickHarness, settle, type PickHarness } from './__test-helpers__/pickHarness'
import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'

describe('BrowserTabPick – a key confirm after a send cleared the routing\'s hover (#530)', () => {
  let h: PickHarness
  beforeEach(async () => {
    h = pickHarness()
    h.routing.dispatch({ type: 'pickButton' })
    await settle()
    h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(h.state().highlighted).toBe(true)
    // The send's close lands after the hover: the routing forgets the element, the hover keeps it.
    h.routing.dispatch({ type: 'sent', now: h.clock.now(), doubleClickMs: DEFAULT_DOUBLE_CLICK_MS })
    // A deliberate Enter, after the double-press interval in which a stray one is dropped.
    h.clock.advance(DEFAULT_DOUBLE_CLICK_MS)
    expect(h.state().highlighted).toBe(false)
  })

  it('Enter captures the element still hovered', async () => {
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    const captured = h.events.find((e) => e.kind === 'captured')
    expect(captured).toBeDefined()
    expect(h.pick.capture?.entry.name.id).toBe('label')
    expect(h.events.some((e) => e.kind === 'note')).toBe(false)
  })

  it('the routing sees the element again once the seed answers', async () => {
    const dispatched = vi.spyOn(h.routing, 'dispatch')
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    const events = dispatched.mock.calls.map(([event]) => event.type)
    // One Enter from the key, one from the seed – never a loop of them.
    expect(events.filter((type) => type === 'enter')).toHaveLength(2)
    expect(events).toContain('hover')
  })

  it('a seed the routing still does not see confirms nothing and does not loop', async () => {
    // A routing that drops the hover: the seed's `enter` would be answered with another seed, without end.
    const dispatch = h.routing.dispatch.bind(h.routing)
    const dispatched = vi.spyOn(h.routing, 'dispatch').mockImplementation((event) => (event.type === 'hover' ? [] : dispatch(event)))
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    expect(dispatched.mock.calls.filter(([event]) => event.type === 'enter')).toHaveLength(1)
    expect(h.events.some((e) => e.kind === 'captured' || e.kind === 'capturing')).toBe(false)
  })
})

/** Pick mode on, the label hovered, Enter: the capture's id (its outline is hidden while it is taken). */
async function captureLabel(h: PickHarness): Promise<string> {
  h.routing.dispatch({ type: 'pickButton' })
  await settle()
  h.contents.mouse('mouseMove', 35, 30)
  await settle()
  h.routing.dispatch({ type: 'enter', now: h.clock.now() })
  await settle()
  const captured = h.events.find((e) => e.kind === 'captured')
  if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(h.events.map((e) => e.kind))}`)
  return captured.captureId
}

describe('BrowserTabPick – Enter after a send with no mouse move (#530)', () => {
  let h: PickHarness
  beforeEach(async () => {
    h = pickHarness()
    const id = await captureLabel(h)
    expect(h.pick.close(id, 'sent')).toBe(true)
    await settle()
    // Select mode stays on; the capture hid the outline and the send does not draw it again.
    expect(h.state().pick).toBe(true)
    expect(h.pick.highlight.record).toBeNull()
    h.events.length = 0
    // A deliberate Enter, after the double-press interval in which a stray one is dropped.
    h.clock.advance(DEFAULT_DOUBLE_CLICK_MS)
  })

  it('outlines the element again and captures it – never "could not be read"', async () => {
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    expect(h.events.some((e) => e.kind === 'captureFailed')).toBe(false)
    expect(h.events.some((e) => e.kind === 'captured')).toBe(true)
    expect(h.pick.capture?.entry.name.id).toBe('label')
  })

  it('the element went meanwhile: the start target is outlined instead, or the tab asks for a mouse move – never a failure', async () => {
    h.page.remove(5)
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    expect(h.events.some((e) => e.kind === 'captureFailed')).toBe(false)
    const outcome = h.events.find((e) => e.kind === 'captured' || (e.kind === 'note' && e.note === 'moveTheMouse'))
    expect(outcome).toBeDefined()
    expect(h.pick.capture?.entry.name.id ?? null).not.toBe('label')
  })
})

describe('BrowserTabPick – keys within the double-press interval after a send (#530, 025-FR-049)', () => {
  let h: PickHarness
  beforeEach(async () => {
    h = pickHarness()
    const id = await captureLabel(h)
    expect(h.pick.close(id, 'sent')).toBe(true)
    await settle()
    h.events.length = 0
  })

  it('a stray Enter right after the send – the rest of a double press – starts nothing', async () => {
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    expect(h.events).toEqual([])
    expect(h.pick.capture).toBeNull()
  })

  it('Up outlines the parent, and an Enter at once confirms it: the keyboard chose a new element', async () => {
    h.pick.refine('parent')
    await settle()
    expect(h.events).toContainEqual(expect.objectContaining({ kind: 'highlight', byKey: true }))
    expect(h.state().ignoreKeyConfirmsUntil).toBe(0)
    h.routing.dispatch({ type: 'enter', now: h.clock.now() })
    await settle()
    expect(h.events.some((e) => e.kind === 'captured')).toBe(true)
    expect(h.pick.capture?.entry.name.id).not.toBe('label')
  })
})
