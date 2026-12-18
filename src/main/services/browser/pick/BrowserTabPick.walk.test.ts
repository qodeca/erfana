// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The arrows move the selection (owner decision 2026-12-17, #530; `pickWalk.ts`),
 * the same rule the two previews run (`shared/comments/__conformance__/pickerKeys.suite.ts`):
 * Up selects the parent, Down always the first child, Left and Right a sibling;
 * the line and the "…" bubble go to the new element; with nothing selected the
 * first arrow selects what is outlined; hover never moves the selection.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import type { PickRefineMove } from '../../../../shared/browser/browserKeys'
import { settle, type PickHarness } from './__test-helpers__/pickHarness'
import { BUTTON_BUBBLE, click, ON_BUTTON, ON_LABEL, selectModeOn, selectRig, type SelectRig } from './__test-helpers__/selectRig'

/** On `p#note` (20–120, 60–90), the button's next sibling. */
const ON_NOTE = { x: 25, y: 65 }

const kinds = (h: PickHarness): string[] => h.events.map((e) => e.kind)
const notes = (h: PickHarness): string[] => h.events.flatMap((e) => (e.kind === 'note' ? [e.note] : []))

describe('BrowserTabPick – the arrows move the selection (owner decision 2026-12-17)', () => {
  let r: SelectRig
  /** The selected element's node id, or null. */
  const selectedId = (): number | null => r.h.pick.selected.target?.node.backendNodeId ?? null
  const outlinedLabel = (): string | undefined => r.h.pick.highlight.record?.label
  const press = async (move: PickRefineMove): Promise<void> => {
    r.h.pick.refine(move)
    await settle()
  }
  const hover = async (at: { x: number; y: number }): Promise<void> => {
    r.h.contents.mouse('mouseMove', at.x, at.y)
    await settle()
  }

  beforeEach(async () => {
    r = selectRig()
    r.h.page.add({ id: 7, tag: 'p', parent: 3, attrs: { id: 'note' }, box: [20, 60, 100, 30] })
    await selectModeOn(r.h)
  })

  it.each(['parent', 'child', 'previous', 'next'] as const)('with only the hover outline, the first arrow (%s) selects the outlined element and moves nothing', async (move) => {
    await hover(ON_LABEL)
    expect(selectedId()).toBeNull()
    expect(r.band.bubble).toBeNull()
    await press(move)
    expect(selectedId()).toBe(5)
    expect(outlinedLabel()).toMatch(/^span#label /)
    expect(r.band.bubble).not.toBeNull()
    expect(notes(r.h)).toEqual([])
    expect(kinds(r.h)).not.toContain('capturing')
  })

  it('the next Up moves the selection to the parent: its line and bubble, and the outline, said by key', async () => {
    await hover(ON_LABEL)
    await press('parent')
    const labelBubble = r.band.bubble
    await press('parent')
    expect(selectedId()).toBe(4)
    expect(outlinedLabel()).toMatch(/^button#save /)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
    expect(r.band.bubble).not.toEqual(labelBubble)
    expect(r.h.events.filter((e) => e.kind === 'highlight').at(-1)).toMatchObject({ byKey: true, label: expect.stringMatching(/^button#save /) })
    expect(kinds(r.h)).not.toContain('capturing')
  })

  it('quick arrows are one walk to wait for: it settles only once the last of them selected its element', async () => {
    await hover(ON_LABEL)
    expect(r.h.pick.walking()).toBeNull()
    r.h.pick.refine('parent')
    r.h.pick.refine('parent')
    const walking = r.h.pick.walking()
    expect(walking).not.toBeNull()
    await walking
    expect(selectedId()).toBe(4)
    expect(r.h.pick.walking()).toBeNull()
  })

  it('quick arrows: the last wins – the element passed on the way is never outlined or selected (plan D34)', async () => {
    await hover(ON_LABEL)
    await press('parent')
    expect(selectedId()).toBe(5)
    const before = r.h.events.length
    const selects = vi.spyOn(r.h.pick.selected, 'select')
    r.h.pick.refine('parent')
    r.h.pick.refine('parent')
    await r.h.pick.walking()
    await settle()
    expect(selectedId()).toBe(3)
    expect(selects.mock.calls.map(([node]) => node.backendNodeId)).toEqual([3])
    const labels = r.h.events.slice(before).flatMap((e) => (e.kind === 'highlight' ? [e.label] : []))
    expect(labels.some((label) => /^button#save /.test(label ?? ''))).toBe(false)
    expect(outlinedLabel()).not.toMatch(/^button#save /)
  })

  it('Down is always the first child: from the parent it is not the element Up came from', async () => {
    await click(r.h, ON_NOTE)
    expect(selectedId()).toBe(7)
    await press('parent')
    expect(selectedId()).toBe(3)
    await press('child')
    expect(selectedId()).toBe(4)
    expect(outlinedLabel()).toMatch(/^button#save /)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
    await press('child')
    expect(selectedId()).toBe(5)
    expect(notes(r.h)).toEqual([])
  })

  it('Left and Right move the selection to the previous and next sibling', async () => {
    await click(r.h, ON_BUTTON)
    await press('next')
    expect(selectedId()).toBe(7)
    expect(outlinedLabel()).toMatch(/^p#note /)
    expect(r.band.bubble).not.toEqual(BUTTON_BUBBLE)
    await press('previous')
    expect(selectedId()).toBe(4)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
  })

  it.each([
    ['Down with nothing inside', ON_LABEL, 5, 'child', 'noChild'],
    ['Right at the last of a level', ON_NOTE, 7, 'next', 'lastSibling'],
    ['Left at the first of a level', ON_BUTTON, 4, 'previous', 'firstSibling']
  ] as const)('%s changes nothing and says so', async (_case, at, id, move, note) => {
    await click(r.h, at)
    const bubble = r.band.bubble
    const outlined = outlinedLabel()
    await press(move)
    expect(notes(r.h)).toEqual([note])
    expect(selectedId()).toBe(id)
    expect(r.band.bubble).toEqual(bubble)
    expect(outlinedLabel()).toBe(outlined)
  })

  it('Up at the top changes nothing and keeps its "Top of the page" note', async () => {
    await click(r.h, ON_BUTTON)
    for (let i = 0; i < 3; i++) await press('parent')
    expect(selectedId()).toBe(1)
    expect(notes(r.h)).toEqual([])
    await press('parent')
    expect(notes(r.h)).toEqual(['topOfPage'])
    expect(selectedId()).toBe(1)
    expect(outlinedLabel()).toMatch(/^html /)
  })

  it('a pointer move after a key move outlines what is under it and never takes the selection; the next arrow walks from the selection', async () => {
    await click(r.h, ON_LABEL)
    await press('parent')
    expect(selectedId()).toBe(4)
    await hover(ON_NOTE)
    expect(outlinedLabel()).toMatch(/^p#note /)
    expect(selectedId()).toBe(4)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
    // From the hovered p#note Down would find nothing inside; from the selected button it is its label.
    await press('child')
    expect(selectedId()).toBe(5)
    expect(outlinedLabel()).toMatch(/^span#label /)
    expect(notes(r.h)).toEqual([])
  })

  it('a click inside an element Up reached selects the element under the pointer', async () => {
    await click(r.h, ON_LABEL)
    await press('parent')
    expect(selectedId()).toBe(4)
    await hover(ON_LABEL)
    await click(r.h, ON_LABEL)
    expect(selectedId()).toBe(5)
    expect(kinds(r.h)).not.toContain('capturing')
  })

  it('Enter after a move opens the menu for the new selection, anchored to its bubble', async () => {
    await click(r.h, ON_LABEL)
    await press('parent')
    expect(r.h.pick.selected.keyConfirm(false)).toBe('open')
    r.h.routing.dispatch({ type: 'openMenu', now: r.h.clock.now() })
    await settle()
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^button#save/)
    expect(captured.pickPoint).toEqual({ x: BUTTON_BUBBLE.x, y: BUTTON_BUBBLE.y + BUTTON_BUBBLE.height + 2 })
  })

  it('with nothing outlined and nothing selected, the first arrow outlines the keyboard start target and selects it (plan D29)', async () => {
    r.h.page.focusedId = 4
    await press('parent')
    expect(outlinedLabel()).toMatch(/^button#save /)
    expect(selectedId()).toBe(4)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
    expect(notes(r.h)).toEqual([])
    await press('parent')
    expect(selectedId()).toBe(3)
  })

  it('selected words count as their element: the arrow moves from it, and an element is what is selected', async () => {
    r.h.page.selection = { text: 'Save', rects: [{ x: 30, y: 25, w: 40, h: 20 }] }
    await r.h.pick.selection.read()
    expect(r.band.bubble).toEqual({ x: 74, y: 23, width: ACTION_BUBBLE_SIZE_PX, height: ACTION_BUBBLE_SIZE_PX })
    expect(selectedId()).toBeNull()
    await press('parent')
    expect(selectedId()).toBe(4)
    expect(r.band.bubble).toEqual(BUTTON_BUBBLE)
  })

  it('two quick arrows are taken in turn: Up, Up from the label selects its grandparent', async () => {
    await click(r.h, ON_LABEL)
    r.h.pick.refine('parent')
    r.h.pick.refine('parent')
    await settle()
    expect(selectedId()).toBe(3)
  })

  it('Esc takes the moved selection away first; Select mode stays on', async () => {
    await click(r.h, ON_LABEL)
    await press('parent')
    expect(r.h.pick.selected.dismiss()).toBe(true)
    expect(r.band.bubble).toBeNull()
    expect(r.h.pick.selected.dismiss()).toBe(false)
    expect(r.h.pick.isActive).toBe(true)
  })

  it('with the menu open the arrows are the menu\'s: the selection stays where it is (plan D34)', async () => {
    await click(r.h, ON_BUTTON)
    r.h.routing.dispatch({ type: 'openMenu', now: r.h.clock.now() })
    await settle()
    expect(r.h.state().surface).toBe('menu')
    await press('parent')
    await press('child')
    expect(selectedId()).toBe(4)
    expect(notes(r.h)).toEqual([])
  })
})
