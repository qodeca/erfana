// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A key selects the outlined element while the page cannot say where it is (issue #720): the "…" bubble must still
 * come, and the log must say whether it did.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockLogger = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { settle } from './__test-helpers__/pickHarness'
import { ON_BUTTON, selectModeOn, selectRig as rig, type SelectRig as Rig } from './__test-helpers__/selectRig'
import { HOLD_DRAIN_TRIES, HOLD_RETRY_MS } from './pickSelectHold'
import { FOLLOW_MS } from './pickSelected'

const BOX = { model: { border: [20, 20, 120, 20, 120, 50, 20, 50], content: [20, 20, 120, 20, 120, 50, 20, 50], width: 100, height: 30 } }

describe('BrowserTabPick – a key select on a page that does not answer', () => {
  let r: Rig
  const enter = (): void => void r.h.routing.dispatch({ type: 'enter', now: r.h.clock.now(), select: true })

  beforeEach(async () => {
    vi.clearAllMocks()
    r = rig()
    await selectModeOn(r.h)
    r.h.contents.mouse('mouseMove', ON_BUTTON.x, ON_BUTTON.y)
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^button#save /)
  })

  it('the key pressed while the page is busy selects once it answers', async () => {
    let answer: () => void = () => undefined
    const busy = new Promise<void>((resolve) => (answer = resolve))
    r.h.page.cdp.handle('DOM.getBoxModel', () => busy.then(() => BOX))
    // The move that blocks the page, then the key.
    r.h.contents.mouse('mouseMove', ON_BUTTON.x + 1, ON_BUTTON.y)
    enter()
    await settle()
    expect(r.band.bubble).toBeNull()
    answer()
    await settle()
    expect(r.band.bubble).not.toBeNull()
    expect(mockLogger.info).toHaveBeenCalledWith('Browser pick: element selected', { bubble: true, box: true })
  })

  it('a first read that fails holds no page without its bubble: the next read draws it, then the page is held', async () => {
    r.h.page.cdp.handle('DOM.getBoxModel', () => {
      throw new Error('Could not compute box model.')
    })
    enter()
    await settle()
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(r.band.bubble).toBeNull()
    expect(mockLogger.info).toHaveBeenCalledWith('Browser pick: element selected', { bubble: false, box: false })
    r.h.page.cdp.handle('DOM.getBoxModel', () => BOX)
    r.h.clock.advance(FOLLOW_MS)
    await settle()
    expect(r.band.bubble).not.toBeNull()
    r.h.clock.advance(HOLD_RETRY_MS)
    await settle()
    expect(r.h.pick.hold.isOn).toBe(true)
  })

  it('an element whose place never comes back gives the page its pointer again, and the page is not frozen', async () => {
    r.h.page.cdp.handle('DOM.getBoxModel', () => {
      throw new Error('Could not compute box model.')
    })
    enter()
    await settle()
    expect(r.h.pick.hold.holdsPointer).toBe(true)
    for (let i = 1; i < HOLD_DRAIN_TRIES; i++) {
      r.h.clock.advance(HOLD_RETRY_MS)
      await settle()
    }
    expect(r.h.pick.hold.holdsPointer).toBe(false)
    expect(r.h.pick.hold.isOn).toBe(false)
  })
})
