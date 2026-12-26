// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The selected element holds the page (owner decision D9, 2026-12-17: "Freeze
 * the page on the click"), as a tab runs it: the real mouse router, the real
 * routing reducer, the pick's real selection and the real freeze over a fake
 * page (`pickSelectHold.ts`, `pickMouse.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'
import { settle } from './__test-helpers__/pickHarness'
import { TabZoomSignal } from '../page/TabZoomSignal'
import { click, ON_BUTTON, ON_LABEL, selectModeOn, selectRig as rig, type SelectRig as Rig } from './__test-helpers__/selectRig'
import type { SelectedMarks } from './pickSelectedMarks'

const ON_BUBBLE = { x: 130, y: 60 }
/** Off every element of the sample page's button. */
const ELSEWHERE = { x: 300, y: 300 }

describe('BrowserTabPick – the selected element holds the page (owner decision D9)', () => {
  let r: Rig
  /** Whether the pick kept a pointer move at `at` from the page. */
  const moveKept = (at: { x: number; y: number }): boolean => r.h.contents.mouse('mouseMove', at.x, at.y)
  const frozen = (): boolean => r.h.pick.freeze.isFrozen
  const gateClosed = (): boolean => r.h.pick.reader.gate.isClosed

  beforeEach(async () => {
    r = rig()
    await selectModeOn(r.h)
  })

  it('before anything is selected the page runs and sees the pointer', () => {
    expect(moveKept(ON_LABEL)).toBe(false)
    expect(frozen()).toBe(false)
  })

  it('the click that selects freezes the page, and the page no longer sees the pointer move', async () => {
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(frozen()).toBe(true)
    expect(gateClosed()).toBe(true)
    expect(r.h.pick.hold.isOn).toBe(true)
    expect(moveKept(ON_BUBBLE)).toBe(true)
  })

  it('hover still outlines other elements on the frozen page', async () => {
    await click(r.h, ON_BUTTON)
    moveKept(ON_LABEL)
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^span#label /)
    expect(frozen()).toBe(true)
  })

  it('the bubble opens the menu on a page that still shows what it showed: the capture is taken with the pointer held, then frozen under the menu', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    expect(r.h.events.map((e) => e.kind)).toContain('captured')
    expect(r.h.state().surface).toBe('menu')
    // The capture's own freeze, not the selection's.
    expect(r.h.pick.hold.isOn).toBe(false)
    expect(frozen()).toBe(true)
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  it.each(['esc', 'sent'] as const)('the menu closes (%s): the page runs again and sees the pointer again; what is selected stays, and a click on it holds the page again', async (reason) => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error('no capture')
    expect(r.h.pick.close(captured.captureId, reason)).toBe(true)
    await settle()
    expect(r.h.state().surface).toBe('none')
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(moveKept(ELSEWHERE)).toBe(false)
    const selected = r.h.pick.selected.target
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(frozen()).toBe(true)
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  // The release of the press that closed the menu held the page again: it stayed paused and silent until Esc.
  it('a click on the page closes the menu: the page runs again and stays running after the button is let go', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    expect(r.h.state().surface).toBe('menu')
    r.h.clock.advance(DEFAULT_DOUBLE_CLICK_MS + 1)
    await click(r.h, ELSEWHERE)
    expect(r.h.state().surface).toBe('none')
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(moveKept(ELSEWHERE)).toBe(false)
  })

  it('an arrow at the end of the tree changes nothing and leaves the page frozen', async () => {
    await click(r.h, ON_BUTTON)
    for (let i = 0; i < 8; i++) r.h.pick.refine('parent')
    await settle()
    const top = r.h.pick.selected.target
    r.h.pick.refine('parent')
    await settle()
    expect(r.h.pick.selected.target).toBe(top)
    expect(frozen()).toBe(true)
  })

  it('Esc clears the selection: the page resumes and sees the pointer again', async () => {
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.dismiss()).toBe(true)
    await settle()
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(moveKept(ON_LABEL)).toBe(false)
  })

  it('Select mode off: the page resumes and sees the pointer again', async () => {
    await click(r.h, ON_BUTTON)
    r.h.routing.dispatch({ type: 'pickButton' })
    await settle()
    expect(r.h.state().pick).toBe(false)
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(moveKept(ON_LABEL)).toBe(false)
  })

  it('a click on another element selects it on the live page and freezes again', async () => {
    await click(r.h, ON_BUTTON)
    moveKept(ON_LABEL)
    await settle()
    await click(r.h, ON_LABEL)
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(5)
    expect(r.band.bubble).not.toBeNull()
    expect(frozen()).toBe(true)
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  it('a click on the selected element changes nothing and leaves the page frozen', async () => {
    await click(r.h, ON_BUTTON)
    const selected = r.h.pick.selected.target
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(frozen()).toBe(true)
  })

  it('an arrow moves the selection on the live page and freezes again', async () => {
    await click(r.h, ON_LABEL)
    expect(frozen()).toBe(true)
    r.h.pick.refine('parent')
    await settle()
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
    expect(frozen()).toBe(true)
    expect(gateClosed()).toBe(true)
  })

  it('the wheel on a frozen page lets it run, so the scroll can be read; the pointer stays held and the wheel reaches the page', async () => {
    await click(r.h, ON_BUTTON)
    expect(r.h.contents.mouse('mouseWheel', ON_BUTTON.x, ON_BUTTON.y)).toBe(false)
    await settle()
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  // The freeze landed after the scroll and stopped the page under the read: the bubble stayed 80 px behind (R3-19).
  it.each([
    ['the wheel on `before-mouse-event`', () => void r.h.contents.mouse('mouseWheel', ON_BUTTON.x, ON_BUTTON.y)],
    ['a scroll on `input-event`', () => r.h.contents.scroll('gestureScrollUpdate')]
  ])('%s between the click and its freeze: the page is not frozen after it, and the selection is read where it went', async (_name, scroll) => {
    // The page has not drawn the mark yet: the pointer is held, the freeze waits (`PickSelectHoldDeps.painted`).
    const { marks } = r.h.pick as unknown as { marks: SelectedMarks }
    let painted: () => void = () => undefined
    vi.spyOn(marks, 'painted').mockImplementationOnce(() => new Promise((resolve) => (painted = () => resolve(true))))
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.hold.holdsPointer).toBe(true)
    expect(r.h.pick.hold.isOn, 'held, not yet frozen').toBe(false)
    const reads = vi.spyOn(r.h.pick.selected, 'scrolled')
    scroll()
    painted()
    await settle()
    expect(r.h.page.cdp.calls('Debugger.pause')).toEqual([])
    expect(frozen()).toBe(false)
    expect(gateClosed()).toBe(false)
    expect(reads).toHaveBeenCalled()
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  it.each(['mouseWheel', 'gestureScrollUpdate', 'gestureScrollEnd'])('own engine: %s, reported on `input-event` only, lets a frozen page run too', async (type) => {
    await click(r.h, ON_BUTTON)
    expect(frozen()).toBe(true)
    r.h.contents.scroll(type)
    await settle()
    expect(frozen()).toBe(false)
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(moveKept(ELSEWHERE)).toBe(true)
  })

  describe('a zoom step', () => {
    const signal = new TabZoomSignal()
    const zoomTo = async (zoom: number): Promise<void> => {
      r.h.contents.zoom = zoom
      signal.changed()
      await settle()
    }
    beforeEach(async () => {
      r = rig({ watchZoom: (listener) => signal.watch(listener) })
      await selectModeOn(r.h)
    })

    // It stayed frozen: the toolbar said 110 %, the page kept its old picture and the bubble its old place.
    it('lets a frozen page run, so it draws the new zoom; the element stays selected and the pointer held', async () => {
      await click(r.h, ON_BUTTON)
      expect(frozen()).toBe(true)
      await zoomTo(1.5)
      expect(frozen()).toBe(false)
      expect(gateClosed()).toBe(false)
      expect(r.h.pick.selected.target).not.toBeNull()
      expect(moveKept(ELSEWHERE)).toBe(true)
    })

    it('under the open menu leaves the page frozen for its capture', async () => {
      await click(r.h, ON_BUTTON)
      await click(r.h, ON_BUBBLE)
      expect(r.h.state().surface).toBe('menu')
      await zoomTo(1.5)
      expect(frozen()).toBe(true)
    })

    it('is not heard any more once the tab is closed', async () => {
      await click(r.h, ON_BUTTON)
      const reads = vi.spyOn(r.h.pick.selected, 'scrolled')
      r.h.pick.dispose()
      await zoomTo(1.5)
      expect(reads).not.toHaveBeenCalled()
    })
  })

  it('any other `input-event` leaves the frozen page frozen', async () => {
    await click(r.h, ON_BUTTON)
    for (const type of ['mouseMove', 'gestureScrollBegin', 'rawKeyDown']) r.h.contents.scroll(type)
    await settle()
    expect(frozen()).toBe(true)
  })

  it('a navigation while the selection\'s freeze is still pausing the page: device mode ends told the page runs', async () => {
    const told: boolean[] = []
    r = rig({ deviceFrozen: (frozen) => void told.push(frozen) })
    await selectModeOn(r.h)
    const pauses: Array<() => void> = []
    r.h.page.cdp.handle('Debugger.pause', () => new Promise<void>((resolve) => void pauses.push(() => resolve())))
    await click(r.h, ON_BUTTON)
    expect(r.h.page.cdp.calls('Debugger.pause')).not.toEqual([])
    r.h.contents.emit('did-navigate', {}, 'https://example.test/next')
    await settle()
    for (const paused of pauses.splice(0)) paused()
    await settle()
    expect(told.at(-1)).toBe(false)
    expect(told).not.toContain(true)
    expect(frozen()).toBe(false)
  })

  it('a navigation that starts under the frozen page lets it run', async () => {
    await click(r.h, ON_BUTTON)
    r.h.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    await settle()
    expect(frozen()).toBe(false)
    expect(moveKept(ON_LABEL)).toBe(false)
  })
})
