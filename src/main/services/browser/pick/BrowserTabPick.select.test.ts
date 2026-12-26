// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's click-selects, bubble-opens interaction (owner decisions
 * 2026-12-16): the real mouse router, the real routing reducer, the pick's
 * real selection and a real outline band over a fake surface.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import { keyDown } from '../input/__test-helpers__/fakeInputContents'
import { settle, type PickHarness } from './__test-helpers__/pickHarness'
import { BUTTON_BUBBLE as BUBBLE, click, ON_BUTTON, ON_LABEL, selectModeOn, selectRig as rig, type SelectRig as Rig } from './__test-helpers__/selectRig'
import { BUBBLE_INK } from './pickOutlineColours'

const ON_BUBBLE = { x: 130, y: 60 }

const kinds = (h: PickHarness): string[] => h.events.map((e) => e.kind)

describe('BrowserTabPick – a click selects, the bubble opens the menu (owner decisions 2026-12-16)', () => {
  let r: Rig
  beforeEach(async () => {
    r = rig()
    await selectModeOn(r.h)
  })

  it('a left click selects the element: its line and the bubble are drawn, and no capture is taken', async () => {
    await click(r.h, ON_BUTTON)
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.h.contents.captures).toBe(0)
    expect(r.h.state().surface).toBe('none')
    expect(r.h.pick.selected.target?.node).toBeDefined()
    expect(r.band.bubble).toEqual(BUBBLE)
    const last = r.draws.at(-1) ?? []
    // The bubble's body, then its three ink dots, on top of everything else.
    expect(last.slice(-4).map((strip) => strip.colour)).toEqual([expect.any(String), BUBBLE_INK, BUBBLE_INK, BUBBLE_INK])
    expect(last.at(-4)?.rect).toEqual(BUBBLE)
    // A click never reaches the page.
    expect(r.prevented).toEqual(['mouseDown:left', 'mouseUp:left'])
  })

  it('a right click on an element not selected does nothing at all: no selection, no capture, and the page never sees it', async () => {
    await click(r.h, ON_BUTTON, 'right')
    r.h.contents.mouse('contextMenu', ON_BUTTON.x, ON_BUTTON.y, 'right')
    await settle()
    expect(r.h.pick.selected.target).toBeNull()
    expect(r.band.bubble).toBeNull()
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.prevented).toEqual(['mouseDown:right', 'mouseUp:right', 'contextMenu:right'])
  })

  it('a right click on the selected element opens its Select menu where the pointer is', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, { x: 100, y: 45 }, 'right')
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^button#save/)
    expect(captured.pickPoint).toEqual({ x: 100, y: 45 })
    expect(r.h.state().surface).toBe('menu')
    expect(r.prevented.slice(-2)).toEqual(['mouseDown:right', 'mouseUp:right'])
  })

  it('a right click on a child of the selected element opens the menu for the selected one', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, { x: 35, y: 30 }, 'right')
    expect(r.h.events.find((e) => e.kind === 'captured')).toMatchObject({ summary: { name: expect.stringMatching(/^button#save/) } })
  })

  describe('an inline element on three lines: the box around them has an empty part before the first line and after the last', () => {
    const WRAPPED = { id: 40, tag: 'a', parent: 2, attrs: { id: 'wrapped' }, box: [400, 300, 100, 60], lines: [[450, 300, 50, 20], [400, 320, 100, 20], [400, 340, 30, 20]] } as const
    const captured = () => r.h.events.find((e) => e.kind === 'captured')
    beforeEach(async () => {
      r.h.page.add(WRAPPED)
      await click(r.h, { x: 460, y: 310 })
      expect(r.h.pick.selected.target?.node.backendNodeId).toBe(40)
    })

    it.each([
      ['before the first line', { x: 410, y: 310 }],
      ['after the last line', { x: 480, y: 350 }]
    ])('a right click in the empty part %s opens nothing', async (_name, at) => {
      await click(r.h, at, 'right')
      expect(captured()).toBeUndefined()
      expect(r.h.state().surface).toBe('none')
    })

    it.each([
      ['the first', { x: 460, y: 310 }],
      ['the last', { x: 410, y: 350 }]
    ])('a right click on %s line opens the menu there', async (_name, at) => {
      await click(r.h, at, 'right')
      expect(captured()).toMatchObject({ pickPoint: at, summary: { name: expect.stringMatching(/^a#wrapped/) } })
    })

    it('an engine that gives no lines: the box around them counts', async () => {
      r.h.page.cdp.handle('DOM.getContentQuads', () => ({ quads: [] }))
      await click(r.h, { x: 460, y: 310 })
      await click(r.h, { x: 410, y: 310 }, 'right')
      expect(r.h.state().surface).toBe('menu')
    })
  })

  describe('a Ctrl+click on macOS: the Control key goes down, then a left press that says nothing of it', () => {
    const ctrlDown = (): void => void r.h.contents.emit('before-input-event', {}, keyDown('Control', ['control'], { code: 'ControlLeft' }))
    beforeEach(async () => {
      r = rig({ mac: true })
      await selectModeOn(r.h)
    })

    it('on the selected element opens its menu where the pointer is, as a right click', async () => {
      await click(r.h, ON_BUTTON)
      ctrlDown()
      await click(r.h, { x: 100, y: 45 })
      const captured = r.h.events.filter((e) => e.kind === 'captured')
      expect(captured).toEqual([expect.objectContaining({ pickPoint: { x: 100, y: 45 } })])
      expect(r.h.state().surface).toBe('menu')
      expect(r.prevented.slice(-2)).toEqual(['mouseDown:left', 'mouseUp:left'])
    })

    it('on an element not selected selects it, as a left click', async () => {
      ctrlDown()
      await click(r.h, ON_BUTTON)
      expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
      expect(kinds(r.h)).not.toContain('capturing')
    })
  })

  describe('Select this element, from the page\'s menu (owner decision 2026-12-25)', () => {
    const closeMenu = async (): Promise<void> => {
      const id = r.h.pick.capture?.id
      if (id === undefined) throw new Error('no menu is open')
      r.h.pick.close(id, 'esc')
      await settle()
    }

    it.each([['on', true], ['off', false]])('opens the menu and keeps the element selected after it closes, with Select mode %s before', async (_name, on) => {
      if (!on) {
        r = rig()
        await settle()
      }
      await r.h.pick.pickAt(ON_BUTTON)
      await settle()
      expect(r.h.state().surface).toBe('menu')
      expect(r.h.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: ON_BUTTON, summary: { name: expect.stringMatching(/^button#save/) } })
      await closeMenu()
      expect(r.h.state()).toMatchObject({ surface: 'none', pick: true })
      expect(r.h.pick.selected.target?.node).toBeDefined()
      expect(r.band.bubble).toEqual(BUBBLE)
    })

    it('takes the place of what was selected before', async () => {
      await click(r.h, ON_BUTTON)
      const button = r.h.pick.selected.target?.node
      await r.h.pick.pickAt(ON_LABEL)
      await settle()
      await closeMenu()
      expect(r.h.pick.selected.target?.node).toBeDefined()
      expect(r.h.pick.selected.target?.node).not.toEqual(button)
    })
  })

  it('a click on the bubble opens the Select menu for the selected element, anchored below the bubble', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^button#save/)
    expect(captured.pickPoint).toEqual({ x: BUBBLE.x, y: BUBBLE.y + BUBBLE.height + 2 })
    expect(r.h.state().surface).toBe('menu')
    // The line and the bubble stay drawn under the open menu.
    expect(r.band.bubble).toEqual(BUBBLE)
  })

  it('hover outlines other elements while one is selected; clicking the selected element changes nothing', async () => {
    await click(r.h, ON_BUTTON)
    const selected = r.h.pick.selected.target
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^span#label /)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(r.band.bubble).toEqual(BUBBLE)
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(kinds(r.h)).not.toContain('capturing')
  })

  // #530 cleanup: a click selects what is under the pointer – a child inside the selected element is another element.
  it('a click on a child of the selected element selects the child; again, nothing changes; Up then moves the selection to the parent', async () => {
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
    r.h.contents.mouse('mouseMove', ON_LABEL.x, ON_LABEL.y)
    await settle()
    await click(r.h, ON_LABEL)
    const child = r.h.pick.selected.target
    expect(child?.node.backendNodeId).toBe(5)
    await click(r.h, ON_LABEL)
    expect(r.h.pick.selected.target).toBe(child)
    expect(kinds(r.h)).not.toContain('capturing')
    r.h.pick.refine('parent')
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^button#save /)
    expect(r.h.pick.selected.target?.node.backendNodeId).toBe(4)
    expect(r.band.bubble).toEqual(BUBBLE)
  })

  it('over the bubble nothing is hit-tested, so the element under it never takes the outline', async () => {
    await click(r.h, ON_BUTTON)
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    const outlined = r.h.pick.highlight.record
    r.h.contents.mouse('mouseMove', ON_BUBBLE.x, ON_BUBBLE.y)
    await settle()
    expect(r.h.pick.highlight.record).toBe(outlined)
  })

  it('Enter selects the outlined element; Enter again opens the menu; Esc closes nothing but the selection first', async () => {
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.selected.keyConfirm(false)).toBe('select')
    r.h.routing.dispatch({ type: 'enter', now: r.h.clock.now(), select: true })
    await settle()
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.band.bubble).not.toBeNull()
    expect(r.h.pick.selected.keyConfirm(false)).toBe('open')
    expect(r.h.pick.selected.dismiss()).toBe(true)
    expect(r.band.bubble).toBeNull()
    expect(r.h.pick.selected.dismiss()).toBe(false)
    expect(r.h.pick.isActive).toBe(true)
  })

  it('Shift+F10 or the Menu key opens the menu for the outlined element at once, which becomes the selected one', async () => {
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.selected.keyConfirm(true)).toBe('open')
    r.h.routing.dispatch({ type: 'openMenu', now: r.h.clock.now() })
    await settle()
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^span#label/)
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(captured.pickPoint).toBeDefined()
  })

  it('selected words get the bubble after their last line; a click on it opens the menu about that text', async () => {
    r.h.page.selection = { text: 'Save', rects: [{ x: 30, y: 25, w: 40, h: 20 }] }
    await r.h.pick.selection.read()
    // Right of the line's end, centred on it.
    expect(r.band.bubble).toEqual({ x: 74, y: 23, width: ACTION_BUBBLE_SIZE_PX, height: ACTION_BUBBLE_SIZE_PX })
    await click(r.h, { x: 80, y: 30 })
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.selection).toBe('Save')
  })

  it('the selection goes with Select mode', async () => {
    await click(r.h, ON_BUTTON)
    r.h.routing.dispatch({ type: 'pickButton' })
    await settle()
    expect(r.h.pick.selected.target).toBeNull()
    expect(r.band.bubble).toBeNull()
  })
})
