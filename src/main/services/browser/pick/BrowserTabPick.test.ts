// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { DEFAULT_CURSOR_CSS } from './pickModeSwitch'
import { CAPTURE_READS_DEADLINE_MS, FREEZE_DRAIN_MS, STILL_MAX_EDGE_PX } from './BrowserTabPick'
import { pickHarness, settle, type PickHarness } from './__test-helpers__/pickHarness'
import { PICK_CHAIN, PICK_FOCUSED, PICK_STYLES } from '../cdp/cdpPickFunctions'
import { OUTER_HTML_CUT } from '../cdp/cdpPinned'
import { SOURCE_HINTS_BUDGET_MS } from '../capture/sourceHints'
import { logger } from '../../LoggingService'
import { PAINT_WAIT_CAP_MS, PAINT_WAIT_SCRIPT, PAINT_WAIT_WORLD_ID } from './pickPainted'
import { CLICK_GUARD_SCRIPT, CLICK_UNGUARD_SCRIPT, SELECTION_CLEAR_WORLD_ID } from './pickSelection'
import { OutlineBand } from './pickBand'
import { SCROLL_SETTLE_MS } from './pickHighlight'
import { PickFreeze } from './pickFreeze'
import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'

/** Pick mode on, the pointer over the label, its highlight shown. */
async function hovering(h: PickHarness, x = 35, y = 30): Promise<void> {
  h.routing.dispatch({ type: 'pickButton' })
  await settle()
  h.contents.mouse('mouseMove', x, y)
  await settle()
}

async function confirmed(h: PickHarness, freeze = false): Promise<string> {
  await hovering(h)
  h.routing.dispatch(freeze ? { type: 'pickShortcut', now: h.clock.now() } : { type: 'enter', now: h.clock.now() })
  await settle()
  const captured = h.events.find((e) => e.kind === 'captured')
  if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(h.events.map((e) => e.kind))}`)
  return captured.captureId
}

const kinds = (h: PickHarness): string[] => h.events.map((e) => e.kind)

describe('BrowserTabPick', () => {
  let h: PickHarness
  beforeEach(() => {
    h = pickHarness()
  })

  describe('pick mode on and off (025-FR-025)', () => {
    it('turns the engine side on with the routing: domains, focus emulation on every frame, default cursor (#507)', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.pick.isActive).toBe(true)
      expect(h.page.cdp.enabled).toBe(1)
      expect(h.page.cdp.calls('Emulation.setFocusEmulationEnabled').map((c) => c.sessionKey)).toEqual(['', 'S1'])
      expect(h.contents.css).toEqual([DEFAULT_CURSOR_CSS])
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.pick.isActive).toBe(false)
      expect(h.page.cdp.disabled).toBe(1)
      expect(h.contents.removedCss).toEqual(['css-1'])
    })

    it('guards the page against the click that ends a drag while Select mode is on, and lifts it as the mode ends (#530)', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.contents.scripts).toEqual([{ worldId: SELECTION_CLEAR_WORLD_ID, code: CLICK_GUARD_SCRIPT }])
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.contents.scripts.at(-1)).toEqual({ worldId: SELECTION_CLEAR_WORLD_ID, code: CLICK_UNGUARD_SCRIPT })
    })

    it('turns focus emulation on for a frame that attaches while pick mode is on', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.page.addFrameTarget('S9', 'F9', 'top')
      h.page.cdp.emit('targetAttached', h.page.cdp.targets.at(-1)!)
      await settle()
      expect(h.page.cdp.calls('Emulation.setFocusEmulationEnabled').map((c) => c.sessionKey)).toContain('S9')
    })

    it('does not start on a detached session', async () => {
      h.page.cdp.attached = false
      h.pick.setMode(true)
      await settle()
      expect(h.pick.isActive).toBe(false)
    })

    it('#499 turns touch off before the engine side, as Chrome’s element picker does, and back on as pick mode ends', async () => {
      const order: string[] = []
      const t = pickHarness({
        suspendTouch: async (suspended) => {
          order.push(`touch ${suspended ? 'off' : 'on'}`)
        }
      })
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(order).toEqual(['touch off'])
      expect(t.page.cdp.enabled).toBe(1)
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(order).toEqual(['touch off', 'touch on'])
    })

    it('#499 touch returns after Esc on the menu, after a send and after a frozen-pick cancel', async () => {
      for (const close of ['esc', 'sent', 'frozen'] as const) {
        const touch: boolean[] = []
        const t = pickHarness({ suspendTouch: async (suspended) => void touch.push(suspended) })
        const id = await confirmed(t, close === 'frozen')
        expect(touch).toEqual([true])
        if (close === 'frozen') expect(t.pick.isFrozen).toBe(true)
        t.pick.close(id, close === 'sent' ? 'sent' : 'esc')
        await settle()
        if (t.pick.isActive) {
          t.routing.dispatch({ type: 'pickEsc' })
          await settle()
        }
        expect(t.pick.isActive).toBe(false)
        expect(touch).toEqual([true, false])
      }
    })

    it('ends silently when the debugger detaches', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.page.cdp.emit('detached', { reason: 'other' } as never)
      await settle()
      expect(h.routing.dispatched.at(-1)).toEqual({ type: 'endSilently' })
      expect(h.pick.isActive).toBe(false)
    })
  })

  describe('a frame that goes while it holds the highlight (025-FR-029)', () => {
    it('ends the highlight and its label with no pointer move; pick mode stays on', async () => {
      await hovering(h, 415, 115)
      expect(h.pick.highlight.record?.node.sessionKey).toBe('S1')
      const frame = h.page.cdp.targets.find((t) => t.sessionKey === 'S1')!
      h.page.cdp.targets = h.page.cdp.targets.filter((t) => t !== frame)
      h.page.cdp.emit('targetDetached', frame)
      await settle()
      expect(h.pick.highlight.record).toBeNull()
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', label: null })
      expect(h.routing.dispatched.at(-1)).toEqual({ type: 'hover', element: false })
      expect(h.pick.isActive).toBe(true)
    })

    it('keeps the highlight when another frame went, or the frame only changed process', async () => {
      await hovering(h)
      const before = h.pick.highlight.record
      h.page.cdp.emit('protocolEvent', { target: h.page.cdp.targets[0], method: 'Page.frameDetached', params: { frameId: 'other', reason: 'remove' } })
      h.page.cdp.emit('protocolEvent', { target: h.page.cdp.targets[0], method: 'Page.frameDetached', params: { frameId: 'top', reason: 'swap' } })
      await settle()
      expect(h.pick.highlight.record).toBe(before)
    })

    it('leaves a held capture alone', async () => {
      await confirmed(h)
      const count = h.events.length
      h.page.cdp.targets = h.page.cdp.targets.filter((t) => t.sessionKey !== 'S1')
      h.page.cdp.emit('protocolEvent', { target: h.page.cdp.targets[0], method: 'Page.frameDetached', params: { frameId: 'F1', reason: 'remove' } })
      await settle()
      expect(h.events.slice(count).filter((e) => e.kind === 'highlight')).toEqual([])
    })
  })

  describe('hover (025-FR-026)', () => {
    it('outlines the element under the pointer and sends its exact label', async () => {
      await hovering(h)
      expect(h.pick.highlight.record?.label).toBe('span#label 40 × 20')
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'highlight', label: 'span#label 40 × 20' })
      expect(h.state().highlighted).toBe(true)
      expect(h.bench.read('highlight')).toHaveLength(1)
    })

    it('hovers the last pointer position as pick mode starts', async () => {
      h.contents.mouse('mouseMove', 35, 30)
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.pick.highlight.record?.node.backendNodeId).toBe(5)
    })

    it('hides the outline over nothing, and says so', async () => {
      await hovering(h)
      h.contents.mouse('mouseMove', 900, 900)
      await settle()
      expect(h.pick.highlight.record).toBeNull()
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', label: null })
      expect(h.state().highlighted).toBe(false)
    })

    it('runs one hit test at a time and takes the latest position', async () => {
      await hovering(h)
      h.contents.mouse('mouseMove', 25, 22)
      h.contents.mouse('mouseMove', 15, 15)
      h.contents.mouse('mouseMove', 415, 115)
      await settle()
      expect(h.pick.highlight.record?.node).toEqual({ sessionKey: 'S1', backendNodeId: 102, frameId: 'F1' })
      expect(h.page.cdp.calls('DOM.getNodeForLocation').filter((c) => c.sessionKey === '').length).toBeLessThanOrEqual(4)
    })

    it('ignores moves while pick mode is off', async () => {
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(h.page.cdp.calls('DOM.getNodeForLocation')).toEqual([])
    })
  })

  describe('Left and Right before a confirm (#530 "Keys")', () => {
    beforeEach(() => {
      h.page.add({ id: 7, tag: 'p', parent: 3, attrs: { id: 'note' }, box: [20, 60, 100, 30] })
      h.page.add({ id: 8, tag: 'p', parent: 3, attrs: { id: 'empty' }, box: [20, 95, 0, 0] })
    })

    it('outlines the next and previous drawn sibling of the outlined element, said by key; the ends are noted', async () => {
      await hovering(h)
      // After Up the outline is the button: Right moves along its level, not the hovered span's.
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      h.pick.refine('next')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^p#note /)
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', byKey: true, label: expect.stringMatching(/^p#note /) })
      // An element with no box is stepped over: the level ends here.
      h.pick.refine('next')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'lastSibling' })
      h.pick.refine('previous')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      h.pick.refine('previous')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'firstSibling' })
      // Up walks from the element Left and Right reached.
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
    })

    it('the first Left or Right with nothing outlined outlines the start target only (plan D29)', async () => {
      h.page.focusedId = 4
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('next')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      h.pick.refine('next')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^p#note /)
    })

    it('a sibling read that fails says the element is gone', async () => {
      await hovering(h)
      h.page.broken.add(5)
      h.pick.refine('next')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'elementGone' })
    })
  })

  describe('click and selection (#530, plan T23)', () => {
    const selected = { text: 'Save', rects: [{ x: 20, y: 20, w: 60, h: 12 }] }

    it('reads the selection; a click on it is a confirm for it – the capture and its summary carry the text', async () => {
      await hovering(h)
      h.page.selection = selected
      await h.pick.selection.read()
      expect(h.pick.selection.text).toBe('Save')
      expect(h.pick.selection.at({ x: 25, y: 22 })).toBe('on')
      expect(h.pick.selection.at({ x: 200, y: 200 })).toBe('off')
      // The router held the press; at the release it arms the selection and dispatches the click.
      h.contents.mouse('mouseDown', 25, 22)
      await settle()
      h.pick.selection.arm()
      h.routing.dispatch({ type: 'pageClick', now: h.clock.now(), doubleClickMs: 500 })
      h.contents.mouse('mouseUp', 30, 22)
      await settle()
      expect(h.pick.capture?.entry.name.id).toBe('save')
      // The press point, not the release's.
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 25, y: 22 })
      expect(h.pick.capture?.moment.selectedText).toBe('Save')
      expect(h.events.find((e) => e.kind === 'captured')).toMatchObject({ summary: { selection: 'Save' } })
      expect(h.pick.selection.takeArmed()).toBeNull()
    })

    it('a confirm that was not armed carries no selection', async () => {
      h.page.selection = selected
      await h.pick.selection.read()
      await confirmed(h)
      expect(h.pick.capture?.moment.selectedText).toBeUndefined()
      expect(h.events.find((e) => e.kind === 'captured')).not.toMatchObject({ summary: { selection: expect.anything() } })
    })

    it('a click off it clears the page selection in its own isolated world, never through a pinned read', async () => {
      h.page.selection = selected
      await h.pick.selection.read()
      h.pick.selection.clear()
      expect(h.pick.selection.at({ x: 25, y: 22 })).toBe('none')
      expect(h.contents.scripts.at(-1)).toEqual({ worldId: 993, code: 'void (getSelection() && getSelection().removeAllRanges())' })
    })

    it('forgets the selection when Select mode ends and on a navigation; nothing selected reads as none', async () => {
      await hovering(h)
      h.page.selection = selected
      await h.pick.selection.read()
      h.routing.dispatch({ type: 'pickEsc' })
      await settle()
      expect(h.pick.selection.text).toBeNull()
      h.page.selection = null
      await h.pick.selection.read()
      expect(h.pick.selection.at({ x: 25, y: 22 })).toBe('none')
    })

    it('reads the selection again after a wheel scroll moved its lines', async () => {
      await hovering(h)
      h.page.selection = selected
      await h.pick.selection.read()
      h.page.selection = { text: 'Save', rects: [{ x: 20, y: 120, w: 60, h: 12 }] }
      h.contents.mouse('mouseWheel', 25, 22)
      await settle()
      expect(h.pick.selection.at({ x: 25, y: 125 })).toBe('on')
    })
  })

  describe('Up and Down before a confirm (025-FR-027)', () => {
    it('Up walks to the parent and Down to the first child; the ends are noted', async () => {
      await hovering(h)
      h.pick.refine('child')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'noChild' })
      expect(h.pick.highlight.record?.label).toMatch(/^span#label /)
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      for (let i = 0; i < 3; i++) h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^html /)
      h.pick.refine('parent')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'topOfPage' })
      h.pick.refine('child')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^body /)
    })

    // Owner decision 2026-12-17: Down keeps no way back – it is always the first drawn child.
    it('Down is always the first child, never the element Up came from', async () => {
      h.page.add({ id: 7, tag: 'p', parent: 3, attrs: { id: 'note' }, box: [20, 60, 100, 30] })
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.contents.mouse('mouseMove', 25, 65) // p#note, the second child of div#outer
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^p#note /)
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
      h.pick.refine('child')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', byKey: true })
      expect(h.events.some((e) => e.kind === 'note' && e.note === 'backAtStart')).toBe(false)
    })

    it('Up from a frame\'s root element goes to the <iframe> that holds the frame', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.contents.mouse('mouseMove', 415, 115) // button#inner, in the cross-site frame
      await settle()
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.node).toEqual({ sessionKey: 'S1', backendNodeId: 101, frameId: 'F1' })
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^iframe#cross /)
      // Down does not go into a frame's document.
      h.pick.refine('child')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'noChild' })
    })

    it('two quick Ups climb two levels: a key waits for the one before it', async () => {
      await hovering(h)
      h.pick.refine('parent')
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
    })

    it('Up with nothing outlined outlines the focused element; the next Up walks from it (plan D29)', async () => {
      h.page.focusedId = 4
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      expect(h.state().highlighted).toBe(true)
      expect(h.page.cdp.calls('Runtime.callFunctionOn').some((c) => (c.params as { functionDeclaration: string }).functionDeclaration === PICK_FOCUSED.source)).toBe(true)
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
    })

    it('a second Up before the first one outlined the start target walks from it, with no "move the mouse" note', async () => {
      h.page.focusedId = 4
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('parent')
      h.pick.refine('parent')
      await settle()
      expect(h.events.filter((e) => e.kind === 'note')).toEqual([])
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
    })

    it('an Enter while an Up is still outlining the start target confirms that element, once', async () => {
      h.page.focusedId = 4
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('parent')
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.events.filter((e) => e.kind === 'note')).toEqual([])
      expect(h.events.filter((e) => e.kind === 'captured')).toHaveLength(1)
      expect(h.pick.capture?.entry.name.id).toBe('save')
    })

    it('Up with nothing outlined and nothing focused outlines the first element in view, 16 DIP in (plan D29)', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('child')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^div#outer /)
      // The next Down walks from it, to its first child.
      h.pick.refine('child')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
    })

    it('the first element in view falls back to the centre when the corner holds only body or html', async () => {
      const t = pickHarness({ viewSize: { width: 800, height: 600 } })
      t.page.add({ id: 7, tag: 'p', parent: 2, attrs: { id: 'middle' }, box: [380, 280, 40, 40] })
      t.page.remove(3)
      t.page.remove(4)
      t.page.remove(5)
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.pick.refine('parent')
      await settle()
      expect(t.pick.highlight.record?.label).toMatch(/^p#middle /)
    })

    it('the seed emits highlight with byKey; keyboard moves say so, pointer hover does not (plan D30)', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.pick.refine('parent')
      await settle()
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'highlight', label: expect.stringMatching(/^div#outer /), byKey: true })
      h.pick.refine('parent')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', byKey: true })
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'highlight', label: 'span#label 40 × 20' })
    })

    it('asks for a mouse move only when there is no start target, and notes a chain that cannot be read', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.page.cdp.handle('DOM.getNodeForLocation', () => {
        throw new Error('No node found at given location')
      })
      h.pick.refine('parent')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'moveTheMouse' })
      expect(h.pick.highlight.record).toBeNull()
      const fresh = pickHarness()
      h = fresh
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.page.broken.add(5)
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      h.pick.refine('parent')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'elementGone' })
    })

    it('an Up reads the parent alone: the whole chain is read only at a confirm, and resting on an element reads nothing', async () => {
      const chainReads = (): number =>
        h.page.cdp.calls('Runtime.callFunctionOn').filter((c) => (c.params as { functionDeclaration?: string }).functionDeclaration === PICK_CHAIN.source).length
      await hovering(h)
      const sent = h.page.cdp.sent.length
      h.clock.advance(1000)
      await settle()
      expect(h.page.cdp.sent.length).toBe(sent)
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
      expect(chainReads()).toBe(0)
    })

    it('keeps the new element outlined when the pointer moves on while an Up reads the parent', async () => {
      await hovering(h)
      // The read takes several round trips; the move to the frame's element lands before it ends.
      h.pick.refine('parent')
      h.contents.mouse('mouseMove', 415, 115)
      await settle()
      expect(h.pick.highlight.record?.node).toEqual({ sessionKey: 'S1', backendNodeId: 102, frameId: 'F1' })
      expect(h.events.filter((e) => e.kind === 'highlight').at(-1)).toMatchObject({ label: h.pick.highlight.record?.label })
    })

    it('outlines the new element again when the pointer moves on while an Up draws its outline', async () => {
      await hovering(h)
      // The move lands (and is outlined) while the Up draws the parent's outline.
      const highlight = h.pick.highlight
      const show = highlight.show.bind(highlight)
      vi.spyOn(highlight, 'show').mockImplementationOnce(async (node) => {
        h.contents.mouse('mouseMove', 415, 115)
        await settle()
        return show(node)
      })
      h.pick.refine('parent')
      await settle()
      expect(h.pick.highlight.record?.node).toEqual({ sessionKey: 'S1', backendNodeId: 102, frameId: 'F1' })
      expect(h.events.filter((e) => e.kind === 'highlight').at(-1)).toMatchObject({ label: h.pick.highlight.record?.label })
    })

    it('moving onto the same element keeps the refined highlight', async () => {
      await hovering(h)
      h.pick.refine('parent')
      await settle()
      h.contents.mouse('mouseMove', 36, 31)
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^span#label /)
    })
  })

  describe('confirm and the held capture (025-FR-053)', () => {
    it('hides the highlight before the screenshot, holds the capture and sends the still image with the summary', async () => {
      const id = await confirmed(h)
      expect(kinds(h)).toEqual(expect.arrayContaining(['capturing', 'captured']))
      const hide = h.page.cdp.sent.findIndex((c) => c.method === 'Overlay.hideHighlight')
      expect(hide).toBeGreaterThan(-1)
      const captured = h.events.find((e) => e.kind === 'captured')!
      expect(captured).toMatchObject({ captureId: id, stillWidth: 1600, stillHeight: 1200, summary: { name: 'span#label', atStart: true } })
      // A key confirm opens the menu at the outline: no pointer point travels (plan D12).
      expect(captured).not.toHaveProperty('pickPoint')
      expect(h.pick.capture?.id).toBe(id)
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 35, y: 30 })
      expect(h.state().surface).toBe('menu')
      expect(h.bench.read('confirmToMenu')).toHaveLength(1)
    })

    it('takes the screenshot only once the page drew two frames after the highlight was hidden (025-AC-034)', async () => {
      let atWait: { hidden: boolean; captures: number } | null = null
      h.contents.onScript = () => {
        atWait = { hidden: h.page.cdp.sent.some((c) => c.method === 'Overlay.hideHighlight'), captures: h.contents.captures }
      }
      await confirmed(h)
      expect(atWait).toEqual({ hidden: true, captures: 0 })
      expect(h.contents.scripts).toEqual([
        { worldId: SELECTION_CLEAR_WORLD_ID, code: CLICK_GUARD_SCRIPT },
        { worldId: PAINT_WAIT_WORLD_ID, code: PAINT_WAIT_SCRIPT }
      ])
      expect(h.contents.captures).toBe(1)
    })

    it('takes the screenshot at the cap when the page draws no frame, and at once when the wait cannot run', async () => {
      h.contents.paint = 'never'
      await hovering(h)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.contents.captures).toBe(0)
      h.clock.advance(PAINT_WAIT_CAP_MS - 1)
      await settle()
      expect(h.contents.captures).toBe(0)
      h.clock.advance(1)
      await settle()
      expect(h.contents.captures).toBe(1)
      expect(h.events.some((e) => e.kind === 'captured')).toBe(true)

      const failing = pickHarness()
      failing.contents.paint = 'fails'
      await confirmed(failing)
      expect(failing.contents.captures).toBe(1)
    })

    it('records the viewport as the whole placed page view at the page zoom, a classic scrollbar included (025-FR-034)', async () => {
      const placed = pickHarness({ viewSize: { width: 800, height: 600 } })
      // The layout viewport leaves out a 15 px classic scrollbar.
      placed.page.viewports.set('', { width: 785, height: 600 })
      await confirmed(placed)
      expect(placed.pick.capture?.moment.viewport).toEqual({ width: 800, height: 600 })
      expect(placed.pick.capture?.moment.image.width).toBe(1600)

      const zoomed = pickHarness({ viewSize: { width: 800, height: 600 } })
      zoomed.contents.zoom = 1.25
      await confirmed(zoomed)
      expect(zoomed.pick.capture?.moment.viewport).toEqual({ width: 640, height: 480 })
    })

    it('#497 records the preset-wide viewport of a page shrunk to fit, the page zoom on top', async () => {
      const scaled = pickHarness({ viewSize: { width: 300, height: 400 }, fitScale: 300 / 768 })
      await confirmed(scaled)
      const viewport = scaled.pick.capture?.moment.viewport
      expect(viewport?.width).toBeCloseTo(768, 6)
      expect(viewport?.height).toBeCloseTo(1024, 6)

      const zoomed = pickHarness({ viewSize: { width: 300, height: 400 }, fitScale: 300 / 768 })
      zoomed.contents.zoom = 1.25
      await confirmed(zoomed)
      expect(zoomed.pick.capture?.moment.viewport?.width).toBeCloseTo(768 / 1.25, 6)
    })

    it('#530 slice 13: decides Add comment\'s target before the capture is announced – the top document\'s anchor steps, read before the freeze – and holds it with the capture (QG SEC-8)', async () => {
      const seen: Array<{ frozen: boolean; input: unknown }> = []
      const t = pickHarness({
        projectRoot: '/project',
        commentTarget: async (input) => {
          seen.push({ frozen: t.pick.isFrozen, input })
          return { state: 'unavailable', url: input.url }
        }
      })
      await confirmed(t, true)
      expect(seen).toHaveLength(1)
      expect(seen[0].frozen).toBe(false)
      expect(seen[0].input).toMatchObject({
        url: t.contents.getURL(),
        shownUrl: t.contents.getURL(),
        projectRoot: '/project',
        steps: [
          { tag: 'html', nth: 1, id: '', classes: [] },
          { tag: 'body', nth: 1, id: '', classes: [] },
          { tag: 'div', nth: 1, id: 'outer', classes: [] },
          { tag: 'button', nth: 1, id: 'save', classes: [] },
          { tag: 'span', nth: 1, id: 'label', classes: [] }
        ]
      })
      const captured = t.events.find((e) => e.kind === 'captured')
      expect(captured?.kind === 'captured' ? captured.summary.comment : null).toEqual({ state: 'unavailable' })
    })

    it('#530 QG-7 S4: keys the target on the document address, not getURL(); no document address, no comment item', async () => {
      const inputs: Array<{ url: string; shownUrl: string }> = []
      const t = pickHarness({
        projectRoot: '/project',
        documentUrl: () => 'http://127.0.0.1:4100/tok/page.html',
        commentTarget: async (input) => (inputs.push(input), null)
      })
      await confirmed(t, true)
      expect(inputs).toEqual([expect.objectContaining({ url: 'http://127.0.0.1:4100/tok/page.html', shownUrl: t.contents.getURL() })])

      const asked = vi.fn(async () => null)
      const none = pickHarness({ projectRoot: '/project', documentUrl: () => null, commentTarget: asked })
      await confirmed(none, true)
      expect(asked).not.toHaveBeenCalled()
    })

    it('#530 slice 13: no comment item without the dep; an element inside a frame gets no anchor steps (main frame only, QG SEC-7)', async () => {
      await confirmed(h)
      const captured = h.events.find((e) => e.kind === 'captured')
      expect(captured?.kind === 'captured' ? captured.summary : {}).not.toHaveProperty('comment')

      const inputs: unknown[] = []
      const t = pickHarness({ commentTarget: async (input) => (inputs.push(input), null) })
      await hovering(t, 420, 115)
      t.routing.dispatch({ type: 'enter', now: t.clock.now() })
      await settle()
      expect(inputs).toEqual([expect.objectContaining({ steps: null })])
    })

    it('#499 records the device and the page’s own pixel ratio, read with the capture before the freeze', async () => {
      const reads: boolean[] = []
      const t = pickHarness({
        captureDevice: async () => {
          reads.push(t.pick.isFrozen)
          return { device: { kind: 'device', name: 'iPhone 12 Pro', orientation: 'portrait', width: 390, height: 844, pixelRatio: 3 }, pageDevicePixelRatio: 3 }
        }
      })
      await confirmed(t, true)
      expect(reads).toEqual([false])
      expect(t.pick.capture?.moment).toMatchObject({ device: { kind: 'device', name: 'iPhone 12 Pro' }, pageDevicePixelRatio: 3 })
    })

    it('#499 records the preset as the facts read with the capture decide it (025-FR-013), and tells device mode when the pick ends', async () => {
      const ended = vi.fn()
      const t = pickHarness({
        captureDevice: async () => ({ device: { kind: 'devTools' }, pageDevicePixelRatio: 2.625, record: { kind: 'none', width: 412, height: 915 } }),
        pickEnded: ended
      })
      await confirmed(t)
      expect(t.pick.capture?.moment).toMatchObject({ device: { kind: 'devTools' }, widthPreset: { kind: 'none', width: 412, height: 915 } })
      expect(ended).not.toHaveBeenCalled()
      t.pick.setMode(false)
      await settle()
      expect(ended).toHaveBeenCalledTimes(1)
    })

    it('#499 records the moment in layout-viewport px under a pinch: the pan and the view over the pinch scale (pageGeometry)', async () => {
      const t = pickHarness({ viewSize: { width: 195, height: 422 }, fitScale: 0.5 })
      t.page.cdp.handle('Page.getLayoutMetrics', () => ({
        cssLayoutViewport: { clientWidth: 980, clientHeight: 2121, pageX: 0, pageY: 0 },
        cssVisualViewport: { offsetX: 515, offsetY: 456, scale: 1 }
      }))
      await confirmed(t)
      expect(t.pick.capture?.moment).toMatchObject({ viewport: { width: 390, height: 844 }, viewportOffset: { x: 515, y: 456 } })
    })

    it('#499 takes the device-size image after the still image is sent and before the freeze; the files use it', async () => {
      const order: string[] = []
      const big = { data: new Uint8Array(1170 * 4 * 2), width: 1170, height: 2 }
      const t = pickHarness({
        deviceImage: async () => {
          order.push(`device image, frozen ${t.pick.isFrozen}, captured ${t.events.some((e) => e.kind === 'captured')}`)
          return big
        }
      })
      await confirmed(t, true)
      await settle()
      expect(order).toEqual(['device image, frozen false, captured true'])
      expect(t.pick.isFrozen).toBe(true)
      await expect(t.pick.capture!.renderMoment()).resolves.toMatchObject({ image: { width: 1170 } })
    })

    it('#499 L-1 tells the device-size image when the menu closes, so the view comes back with it', async () => {
      const signals: AbortSignal[] = []
      const t = pickHarness({
        deviceImage: (menuClosed) => {
          signals.push(menuClosed)
          return new Promise(() => undefined)
        }
      })
      await confirmed(t)
      expect(signals).toHaveLength(1)
      expect(signals[0]!.aborted).toBe(false)
      t.pick.release()
      expect(signals[0]!.aborted).toBe(true)
    })

    it('#499 keeps the view-size image when no device-size image comes', async () => {
      const t = pickHarness({ deviceImage: async () => null })
      await confirmed(t)
      const moment = await t.pick.capture!.renderMoment()
      expect(moment).toBe(t.pick.capture!.moment)
    })

    it('#499 without the device read: no emulation, the page ratio unknown', async () => {
      await confirmed(h)
      expect(h.pick.capture?.moment).toMatchObject({ device: { kind: 'desktop' }, pageDevicePixelRatio: null })
    })

    it('caps the still image at 4096 px a side', async () => {
      h.contents.image = { width: 3000, height: 1000, scale: 2, alpha: 255 }
      await confirmed(h)
      const captured = h.events.find((e) => e.kind === 'captured')
      expect(captured).toMatchObject({ stillWidth: STILL_MAX_EDGE_PX })
    })

    it('a key confirm while the next outline is still being drawn picks the shown element at its own point, not the newer pointer point (025-FR-053)', async () => {
      await hovering(h)
      // The outline of the element the pointer moved on to has not been drawn yet.
      let draw: (() => void) | undefined
      h.page.cdp.handle('Overlay.highlightQuad', () => new Promise<void>((resolve) => (draw = resolve)))
      h.contents.mouse('mouseMove', 25, 22)
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^span#label /)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      draw?.()
      await settle()
      expect(h.pick.capture?.entry.name.id).toBe('label')
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 35, y: 30 })
    })

    it('a key confirm after the pointer moved within the outlined element picks it at the newer point (025-FR-053)', async () => {
      await hovering(h)
      h.contents.mouse('mouseMove', 36, 31)
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^span#label /)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.pick.capture?.entry.name.id).toBe('label')
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 36, y: 31 })
    })

    it('re-hit-tests at a click and captures the element under it', async () => {
      await hovering(h)
      // BrowserTabInput's listener runs first and dispatches the click; the pick controller then records the point.
      h.routing.dispatch({ type: 'pageClick', now: h.clock.now(), doubleClickMs: 500 })
      h.contents.mouse('mouseDown', 25, 22)
      await settle()
      expect(h.pick.capture?.entry.name.id).toBe('save')
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 25, y: 22 })
      // A pointer confirm opens the Select menu at the press point (plan D12).
      expect(h.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: { x: 25, y: 22 } })
    })

    it('a press and its release in one task (sendInputEvent) still open the menu at the press point (#530 Fix A)', async () => {
      await hovering(h)
      // No await between them: the press's expiry is still queued when the release dispatches its confirm.
      h.contents.mouse('mouseDown', 25, 22)
      h.routing.dispatch({ type: 'pageClick', now: h.clock.now(), doubleClickMs: 500 })
      h.contents.mouse('mouseUp', 25, 22)
      await settle()
      expect(h.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: { x: 25, y: 22 } })
    })

    it('fails the capture with its reason when the screenshot stays empty; pick mode stays on', async () => {
      h.faults.armEmptyCaptures(2)
      await hovering(h)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'captureFailed', reason: 'The screenshot came back empty' })
      expect(h.pick.capture).toBeNull()
      expect(h.state()).toMatchObject({ pick: true, capturing: false, surface: 'none' })
    })

    it('fails the capture when the highlighted element cannot be read', async () => {
      await hovering(h)
      h.page.broken.add(5)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'captureFailed', reason: 'The capture could not be taken' })
    })

    it('fails the capture when nothing is highlighted', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      await h.pick.startCapture()
      expect(h.events.at(-1)).toMatchObject({ kind: 'captureFailed', reason: 'The element under the pointer could not be read' })
    })

    describe('a capture the routing cancels while it is taken (025-AC-063)', () => {
      /** Confirm by `event`, and leave the capture waiting for the page to paint before its screenshot. */
      async function confirmPending(event: 'enter' | 'pickShortcut'): Promise<void> {
        h.routing.dispatch({ type: event, now: h.clock.now() })
        await settle()
        expect(h.contents.captures).toBe(0)
      }

      beforeEach(async () => {
        await hovering(h)
        h.contents.paint = 'never'
      })

      it('is never held and opens no menu once focus left the tab; the renderer hears the pick ended', async () => {
        await confirmPending('pickShortcut')
        h.routing.dispatch({ type: 'focusOut' })
        h.clock.advance(PAINT_WAIT_CAP_MS)
        await settle()
        expect(h.contents.captures).toBe(1)
        expect(kinds(h)).not.toContain('captured')
        expect(h.events.at(-1)).toEqual({ tabId: expect.any(String), kind: 'ended', reason: 'user' })
        expect(h.pick.capture).toBeNull()
        expect(h.pick.isFrozen).toBe(false)
        expect(h.state()).toMatchObject({ pick: true, capturing: false, surface: 'none' })
      })

      it('leaves a newer confirm alone: only its capture is held, opens the menu and freezes', async () => {
        await confirmPending('enter')
        h.routing.dispatch({ type: 'focusOut' })
        h.routing.dispatch({ type: 'focusPage', from: 'tab' })
        h.contents.mouse('mouseMove', 35, 30)
        await settle()
        await confirmPending('pickShortcut')
        h.clock.advance(PAINT_WAIT_CAP_MS)
        await settle()
        const captured = h.events.filter((e) => e.kind === 'captured')
        expect(captured).toHaveLength(1)
        expect(kinds(h)).not.toContain('ended')
        expect(h.pick.capture?.id).toBe(captured[0].kind === 'captured' ? captured[0].captureId : null)
        expect(h.state()).toMatchObject({ surface: 'menu', capturing: false, frozen: true })
        expect(h.pick.isFrozen).toBe(true)
      })

      it('reports no capture failure when the cancelled capture fails: the pick ended without a send', async () => {
        h.faults.armEmptyCaptures(2)
        await confirmPending('enter')
        h.routing.dispatch({ type: 'focusOut' })
        // The empty first screenshot is retried after a second paint wait.
        for (const attempt of [1, 2]) {
          h.clock.advance(PAINT_WAIT_CAP_MS)
          await settle()
          expect(h.contents.captures).toBe(attempt)
        }
        expect(kinds(h)).not.toContain('captureFailed')
        expect(h.routing.dispatched.map((e) => e.type)).not.toContain('captureFailed')
        expect(h.events.at(-1)).toMatchObject({ kind: 'ended', reason: 'user' })
      })
    })

    it('reads the facts and hints after the menu shows', async () => {
      await confirmed(h)
      await settle()
      expect(h.page.cdp.calls('Runtime.callFunctionOn').some((c) => String((c.params as { functionDeclaration: string }).functionDeclaration).includes('getComputedStyle'))).toBe(true)
      const el = await h.pick.capture!.element()
      expect(el.facts.outerHtml).toBe('<span></span>')
    })

    it('closing the menu re-outlines the same element once the page runs again (QG-4b M5)', async () => {
      const id = await confirmed(h)
      await settle()
      expect(h.pick.isFrozen).toBe(true)
      expect(h.pick.highlight.record).toBeNull()
      expect(h.pick.close(id, 'esc')).toBe(true)
      await settle()
      expect(h.pick.isFrozen).toBe(false)
      expect(h.pick.highlight.record?.label).toBe('span#label 40 × 20')
      expect(h.state()).toMatchObject({ pick: true, surface: 'none', highlighted: true })
      // The outline went out after the resume: no page function met the paused page.
      const resume = h.page.cdp.sent.map((c) => c.method).lastIndexOf('Debugger.resume')
      const outline = h.page.cdp.sent.map((c) => c.method).lastIndexOf('Overlay.highlightQuad')
      expect(outline).toBeGreaterThan(resume)
      // The pointer back on it keeps the same outline (no stale "same element" skip).
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(h.pick.highlight.record?.label).toBe('span#label 40 × 20')
    })

    it('Esc then Enter reopens the menu for the same element (QG-4b M5)', async () => {
      const first = await confirmed(h)
      await settle()
      h.pick.close(first, 'esc')
      await settle()
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      const second = h.pick.capture
      expect(second?.id).not.toBe(first)
      expect(second?.entry.name.id).toBe('label')
      expect(second?.moment.pickPoint).toEqual({ x: 35, y: 30 })
      expect(h.state().surface).toBe('menu')
    })

    it('Enter with nothing outlined seeds the start target and confirms it (plan D29)', async () => {
      h.page.focusedId = 4
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.events.find((e) => e.kind === 'highlight')).toMatchObject({ byKey: true })
      expect(h.pick.capture?.entry.name.id).toBe('save')
      // The focused element's pick point is its box's centre.
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 70, y: 35 })
      expect(h.state().surface).toBe('menu')
    })

    it('Enter with no start target shows the note and captures nothing', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.page.cdp.handle('DOM.getNodeForLocation', () => {
        throw new Error('No node found at given location')
      })
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'note', note: 'moveTheMouse' })
      expect(h.pick.capture).toBeNull()
      expect(h.state().capturing).toBe(false)
    })

    it('records the point of a right press, which confirms like a left one (plan D11)', async () => {
      await hovering(h)
      h.routing.dispatch({ type: 'pageClick', now: h.clock.now(), doubleClickMs: 500 })
      h.contents.mouse('mouseDown', 25, 22, 'right')
      await settle()
      expect(h.pick.capture?.entry.name.id).toBe('save')
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 25, y: 22 })
      // A pointer confirm opens the Select menu at the press point (plan D12).
      expect(h.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: { x: 25, y: 22 } })
    })

    it('the capture is kept until cancel or sent', async () => {
      const id = await confirmed(h)
      await settle()
      h.routing.dispatch({ type: 'dialogOpen' })
      h.clock.advance(60_000)
      await settle()
      expect(h.pick.capture?.id).toBe(id)
      h.pick.close(id, 'cancel')
      expect(h.pick.capture).toBeNull()

      const t = pickHarness()
      const sent = await confirmed(t)
      t.clock.advance(60_000)
      await settle()
      expect(t.pick.capture?.id).toBe(sent)
      t.pick.close(sent, 'sent')
      expect(t.pick.capture).toBeNull()
    })

    it('nothing is flashed after a send; Select mode stays on (plan D24)', async () => {
      const id = await confirmed(h)
      await settle()
      const drawnBefore = h.page.cdp.calls('Overlay.highlightQuad').length
      h.pick.close(id, 'sent')
      await settle()
      h.clock.advance(5_000)
      await settle()
      expect(h.page.cdp.calls('Overlay.highlightQuad').length).toBe(drawnBefore)
      expect(h.pick.highlight.record).toBeNull()
      expect(h.pick.isActive).toBe(true)
      expect(h.pick.isFrozen).toBe(false)
      expect(h.state()).toMatchObject({ pick: true, surface: 'none' })
      // The next hover outlines as usual.
      h.contents.mouse('mouseMove', 25, 22)
      await settle()
      expect(h.pick.highlight.record?.label).toMatch(/^button#save /)
    })
  })

  describe('freeze on every confirm (ADR 0008, plan D10)', () => {
    it('a click confirm freezes after facts and hints', async () => {
      await hovering(h)
      h.routing.dispatch({ type: 'pageClick', now: h.clock.now(), doubleClickMs: 500 })
      h.contents.mouse('mouseDown', 35, 30)
      await settle()
      const id = h.pick.capture!.id
      expect(h.pick.isFrozen).toBe(true)
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'frozen', captureId: id })
      const methods = h.page.cdp.sent.map((c) => c.method)
      const pause = methods.indexOf('Debugger.pause')
      // The facts (outer HTML, styles) went out before the pause; no page function after it.
      const reads = h.page.cdp.sent.filter((c) => c.method === 'Runtime.callFunctionOn')
      expect(reads.some((c) => (c.params as { functionDeclaration: string }).functionDeclaration === OUTER_HTML_CUT.source)).toBe(true)
      expect(methods.lastIndexOf('Runtime.callFunctionOn')).toBeLessThan(pause)
      expect(kinds(h).indexOf('refined')).toBeLessThan(kinds(h).indexOf('frozen'))
      expect(h.state()).toMatchObject({ surface: 'menu', frozen: true })
    })

    it('facts that never answer (the page’s main thread blocked 5 s): the gate closes at the deadline, no Runtime.callFunctionOn is sent after Debugger.pause, the freeze is skipped while a call is in flight, and writeCapture still completes', async () => {
      const blocked = new Promise<void>((resolve) => h.clock.setTimeout(resolve, 5_000))
      const facts = new Set([OUTER_HTML_CUT.source, PICK_STYLES.source])
      await hovering(h)
      h.page.stall = (source) => (facts.has(source) ? blocked : null)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      const capture = h.pick.capture!
      expect(h.state().surface).toBe('menu')
      h.clock.advance(SOURCE_HINTS_BUDGET_MS)
      await settle()
      expect(h.pick.reader.gate.isClosed).toBe(false)
      h.clock.advance(CAPTURE_READS_DEADLINE_MS - SOURCE_HINTS_BUDGET_MS)
      await settle()
      expect(h.pick.reader.gate.isClosed).toBe(true)
      expect(h.pick.reader.gate.pending).toBeGreaterThan(0)
      const sentAtGate = h.page.cdp.calls('Runtime.callFunctionOn').length
      h.clock.advance(FREEZE_DRAIN_MS)
      await settle()
      // Skipped: never paused, still captured, input still dropped (the routing keeps the menu).
      expect(h.page.cdp.calls('Debugger.pause')).toEqual([])
      expect(h.pick.isFrozen).toBe(false)
      expect(h.events.some((e) => e.kind === 'frozen')).toBe(false)
      expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Browser pick: freeze skipped – a page call is still running', expect.any(Object))
      // The send reads what it has: the facts resolve to the snapshot, marked not read; nothing new goes to the page.
      const element = await capture.element()
      expect(element.facts).toMatchObject({ notRead: true, outerHtml: '' })
      expect(h.page.cdp.calls('Runtime.callFunctionOn').length).toBe(sentAtGate)
      // The page unblocks: the calls answer, nothing more is sent while the capture is held.
      h.clock.advance(5_000)
      await settle()
      expect(h.pick.reader.gate.pending).toBe(0)
      expect(h.page.cdp.calls('Runtime.callFunctionOn').length).toBe(sentAtGate)
      // Released: the gate opens again.
      h.pick.close(capture.id, 'cancel')
      expect(h.pick.reader.gate.isClosed).toBe(false)
    })

    it('a call in flight that answers within the drain lets the freeze go ahead', async () => {
      // A page function still running at the deadline that answers 100 ms later.
      const slow = new Promise<void>((resolve) => h.clock.setTimeout(resolve, CAPTURE_READS_DEADLINE_MS + 100))
      await hovering(h)
      h.page.stall = (source) => (source === OUTER_HTML_CUT.source ? slow : null)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      h.clock.advance(CAPTURE_READS_DEADLINE_MS)
      await settle()
      expect(h.pick.reader.gate.isClosed).toBe(true)
      expect(h.pick.isFrozen).toBe(false)
      h.clock.advance(100)
      await settle()
      expect(h.pick.isFrozen).toBe(true)
      const methods = h.page.cdp.sent.map((c) => c.method)
      expect(methods.lastIndexOf('Runtime.callFunctionOn')).toBeLessThan(methods.indexOf('Debugger.pause'))
      // The page resumes: the gate opens.
      h.pick.close(h.pick.capture!.id, 'esc')
      await settle()
      expect(h.pick.reader.gate.isClosed).toBe(false)
    })
  })

  describe('the page-call gate across captures (QG-8 F3)', () => {
    it('a thaw of capture A that lands while capture B is held leaves B\'s gate closed', async () => {
      const idA = await confirmed(h, true)
      await settle()
      expect(h.pick.isFrozen).toBe(true)
      // A's resume goes out, but its answer is slow to come back.
      let thawLands: () => void = () => undefined
      const slowThaw = new Promise<void>((resolve) => (thawLands = resolve))
      const original = PickFreeze.prototype.unfreeze
      const spy = vi.spyOn(PickFreeze.prototype, 'unfreeze').mockImplementation(async function (this: PickFreeze) {
        await original.call(this)
        await slowThaw
      })
      try {
        h.pick.close(idA, 'esc')
        await settle()
        expect(h.pick.capture).toBeNull()
        // B is confirmed while A's thaw is still in flight (the gate opened for its reads).
        h.pick.reader.gate.open()
        h.contents.mouse('mouseMove', 36, 31)
        await settle()
        h.routing.dispatch({ type: 'enter', now: h.clock.now() })
        await settle()
        const b = h.pick.capture
        expect(b).not.toBeNull()
        expect(b!.id).not.toBe(idA)
        expect(h.pick.reader.gate.isClosed).toBe(true)
        thawLands()
        await settle()
        expect(h.pick.capture).toBe(b)
        expect(h.pick.reader.gate.isClosed).toBe(true)
      } finally {
        spy.mockRestore()
      }
    })

    it('a thaw with no capture held, or of the held capture itself, opens the gate', async () => {
      const id = await confirmed(h, true)
      await settle()
      expect(h.pick.reader.gate.isClosed).toBe(true)
      h.pick.close(id, 'esc')
      await settle()
      expect(h.pick.capture).toBeNull()
      expect(h.pick.reader.gate.isClosed).toBe(false)
    })
  })

  describe('keys, moves and confirms while Select mode is still turning on (plan D29)', () => {
    /** A harness whose touch suspension – the first step of turning on – waits until `release` is called. */
    function slowStart(): { t: PickHarness; release: () => void } {
      let release: () => void = () => undefined
      const t = pickHarness({ suspendTouch: (suspended) => (suspended ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve()) })
      t.page.cdp.gatePickDomains = true
      return { t, release: () => release() }
    }

    it('an Up before the pick domains are on outlines the start target once they are, with no "move the mouse" note', async () => {
      const { t, release } = slowStart()
      t.page.focusedId = 4
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.pick.refine('parent')
      await settle()
      expect(t.page.cdp.enabled).toBe(0)
      expect(t.events.some((e) => e.kind === 'note')).toBe(false)
      release()
      await settle()
      expect(t.pick.highlight.record?.label).toMatch(/^button#save /)
      expect(t.events.some((e) => e.kind === 'note')).toBe(false)
    })

    it('an Enter before the pick domains are on seeds and confirms the start target once they are', async () => {
      const { t, release } = slowStart()
      t.page.focusedId = 4
      t.routing.dispatch({ type: 'pickButton' })
      t.routing.dispatch({ type: 'enter', now: t.clock.now() })
      await settle()
      expect(t.pick.capture).toBeNull()
      release()
      await settle()
      expect(t.pick.capture?.entry.name.id).toBe('save')
      expect(t.state().surface).toBe('menu')
      expect(t.events.some((e) => e.kind === 'note')).toBe(false)
    })

    it('a move before the pick domains are on is hit-tested once they are, not answered with an empty highlight', async () => {
      const { t, release } = slowStart()
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(t.events.filter((e) => e.kind === 'highlight')).toEqual([])
      release()
      await settle()
      expect(t.pick.highlight.record?.label).toBe('span#label 40 × 20')
      expect(t.events.filter((e) => e.kind === 'highlight')).toEqual([{ tabId: 'tab-1', kind: 'highlight', label: 'span#label 40 × 20' }])
    })

    it('F-02 the hover where the pointer already is lands before a key seed, and the seed keeps it: one outline, no race', async () => {
      const { t, release } = slowStart()
      t.page.focusedId = 4
      t.contents.mouse('mouseMove', 35, 30)
      t.routing.dispatch({ type: 'pickButton' })
      t.routing.dispatch({ type: 'enter', now: t.clock.now() })
      await settle()
      release()
      await settle()
      // The pointer's element is confirmed; the focused button was never read as a start target.
      expect(t.pick.capture?.entry.name.id).toBe('label')
      expect(t.page.cdp.calls('Runtime.callFunctionOn').some((c) => (c.params as { functionDeclaration?: string }).functionDeclaration === PICK_FOCUSED.source)).toBe(false)
      expect(t.events.filter((e) => e.kind === 'highlight')).toEqual([{ tabId: 'tab-1', kind: 'highlight', label: 'span#label 40 × 20' }])
      expect(t.events.some((e) => e.kind === 'note')).toBe(false)
    })

    /** Stop a runaway seed/enter loop from inside – it never yields, so the test would hang rather than fail. */
    function countEnters(t: PickHarness): () => number {
      const dispatch = t.routing.dispatch.bind(t.routing)
      let enters = 0
      t.routing.dispatch = (event) => {
        if (event.type === 'enter' && ++enters > 5) throw new Error('Enter was dispatched again and again')
        return dispatch(event)
      }
      return () => enters
    }

    it('Enter after a send with no move confirms the element still under the pointer (#530): no seed asked again and again', async () => {
      h.page.focusedId = 4
      const id = await confirmed(h)
      expect(h.pick.close(id, 'sent')).toBe(true)
      await settle()
      // The send leaves nothing outlined for the routing; the hover keeps the pointer's element (#530).
      expect(h.state().highlighted).toBe(false)
      const enters = countEnters(h)
      // A deliberate Enter, after the double-press interval in which a stray one is dropped (#530).
      h.clock.advance(DEFAULT_DOUBLE_CLICK_MS)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(enters()).toBeLessThanOrEqual(2)
      const captures = h.events.filter((e) => e.kind === 'captured')
      expect(captures).toHaveLength(2)
      expect(captures[1]).toMatchObject({ summary: { name: 'span#label' } })
      expect(h.state().surface).toBe('menu')
    })

    it('Enter after a send and a move back over the same element confirms it once', async () => {
      const id = await confirmed(h)
      h.pick.close(id, 'sent')
      await settle()
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(h.state().highlighted).toBe(true)
      const enters = countEnters(h)
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(enters()).toBe(1)
      const captures = h.events.filter((e) => e.kind === 'captured')
      expect(captures).toHaveLength(2)
      expect(captures[1]).toMatchObject({ summary: { name: 'span#label' } })
    })

    /** Hold the next `DOM.getNodeForLocation` (a hit test) until the returned release is called. */
    function holdNextHitTest(t: PickHarness): () => void {
      const cdp = t.page.cdp
      const send = cdp.send.bind(cdp)
      let release: () => void = () => undefined
      const held = new Promise<void>((resolve) => (release = resolve))
      let holding = true
      cdp.send = (method, params, sessionKey) => {
        if (!holding || method !== 'DOM.getNodeForLocation') return send(method, params, sessionKey)
        holding = false
        return held.then(() => send(method, params, sessionKey))
      }
      return () => release()
    }

    it('F-02 a move that arrives while the start replays the earlier pointer is outlined, not dropped', async () => {
      const t = pickHarness()
      t.page.cdp.gatePickDomains = true
      // The pointer rests on the body margin before Select mode (an e2e page's input probe leaves it there).
      t.contents.mouse('mouseMove', 5, 5)
      const releaseHit = holdNextHitTest(t)
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      // The start's replay of (5, 5) is hit-testing; the user's move to the label lands now.
      t.contents.mouse('mouseMove', 35, 30)
      await settle()
      releaseHit()
      await settle()
      expect(t.pick.highlight.record?.label).toBe('span#label 40 × 20')
      expect(t.events.filter((e) => e.kind === 'highlight').at(-1)).toEqual({ tabId: 'tab-1', kind: 'highlight', label: 'span#label 40 × 20' })
    })

    it('F-02 an Enter pressed while the start replays the earlier pointer confirms where the pointer went next', async () => {
      const t = pickHarness()
      t.page.cdp.gatePickDomains = true
      t.contents.mouse('mouseMove', 5, 5)
      const releaseHit = holdNextHitTest(t)
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.contents.mouse('mouseMove', 35, 30)
      t.routing.dispatch({ type: 'enter', now: t.clock.now() })
      await settle()
      expect(t.pick.capture).toBeNull()
      releaseHit()
      await settle()
      expect(t.pick.capture?.entry.name.id).toBe('label')
    })

    it('F-02 a pointer that left the page is not replayed at the start: the key starts from the start target', async () => {
      const { t, release } = slowStart()
      t.page.focusedId = 4
      t.contents.mouse('mouseMove', 35, 30)
      t.contents.mouse('mouseLeave', 35, 30)
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.pick.refine('parent')
      release()
      await settle()
      expect(t.pick.highlight.record?.label).toMatch(/^button#save /)
      expect(t.events.some((e) => e.kind === 'highlight' && e.label === 'span#label 40 × 20')).toBe(false)
    })

    it('F-05 an Up and a Down pressed in quick succession share one seed: the start target is read once, and no "move the mouse"', async () => {
      const { t, release } = slowStart()
      t.page.focusedId = 4
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.pick.refine('parent')
      t.pick.refine('child')
      release()
      await settle()
      const focusedReads = t.page.cdp.calls('Runtime.callFunctionOn').filter((c) => (c.params as { functionDeclaration?: string }).functionDeclaration === PICK_FOCUSED.source)
      expect(focusedReads).toHaveLength(1)
      expect(t.pick.highlight.record).not.toBeNull()
      expect(t.events.some((e) => e.kind === 'note' && e.note === 'moveTheMouse')).toBe(false)
    })

    it('F-03 Select mode turned off while it was turning on leaves no focus emulation on, and the pick domains off', async () => {
      const { t, release } = slowStart()
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      t.routing.dispatch({ type: 'pickButton' })
      await settle()
      release()
      await settle()
      expect(t.pick.isActive).toBe(false)
      expect(t.page.cdp.calls('Emulation.setFocusEmulationEnabled').filter((c) => (c.params as { enabled: boolean }).enabled)).toEqual([])
      // Not left on: never enabled after the off, or disabled again by it.
      expect(t.page.cdp.disabled).toBeGreaterThanOrEqual(t.page.cdp.enabled)
    })
  })

  describe('seedThenConfirm (QG-8 F8)', () => {
    it('confirms nothing when Select mode ended while the start target was being found', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      // Select mode ends before the seed answers.
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.pick.capture).toBeNull()
      expect(h.events.some((e) => e.kind === 'captured' || e.kind === 'capturing')).toBe(false)
      expect(h.events.some((e) => e.kind === 'note')).toBe(false)
    })
  })

  describe('freeze (ADR 0008)', () => {
    it('reads every chain entry, then pauses the page and says so; closing the menu resumes it', async () => {
      const id = await confirmed(h, true)
      await settle()
      expect(h.pick.isFrozen).toBe(true)
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'frozen', captureId: id })
      const pause = h.page.cdp.sent.findIndex((c) => c.method === 'Debugger.pause')
      const lastCall = h.page.cdp.sent.map((c) => c.method).lastIndexOf('Runtime.callFunctionOn')
      expect(lastCall).toBeLessThan(pause)
      expect(h.state().frozen).toBe(true)
      h.pick.close(id, 'esc')
      await settle()
      expect(h.pick.isFrozen).toBe(false)
      expect(h.page.cdp.calls('Debugger.resume').length).toBeGreaterThan(0)
    })

    it('runs no page function while frozen: an Up refines nothing, and the send reads the prefetched facts', async () => {
      const id = await confirmed(h, true)
      await settle()
      const before = h.page.cdp.calls('Runtime.callFunctionOn').length
      const eventsBefore = h.events.length
      expect(h.pick.refine('parent')).toBeUndefined()
      await settle()
      expect(h.events.length).toBe(eventsBefore)
      expect(h.pick.capture?.id).toBe(id)
      expect(h.pick.capture?.entry.name.id).toBe('label')
      const el = await h.pick.capture!.element()
      expect(el.hints.sourceAttributes).toEqual([['data-source', 'src/Save.tsx:4']])
      expect(h.page.cdp.calls('Runtime.callFunctionOn').length).toBe(before)
    })

    it('counts a resume from DevTools as closing without sending', async () => {
      await confirmed(h, true)
      await settle()
      h.page.cdp.emit('protocolEvent', { target: h.page.cdp.targets[0], method: 'Debugger.resumed', params: {} })
      await settle()
      expect(h.pick.capture).toBeNull()
      expect(h.events.at(-1)).toMatchObject({ kind: 'ended', reason: 'user' })
      expect(h.state().surface).toBe('none')
    })

    it('does not freeze when the menu closed before the hints finished', async () => {
      await hovering(h)
      h.routing.dispatch({ type: 'pickShortcut', now: h.clock.now() })
      await Promise.resolve()
      await settle()
      const id = h.pick.capture!.id
      h.pick.close(id, 'esc')
      await settle()
      expect(h.pick.isFrozen).toBe(false)
    })
  })

  describe('the menu', () => {
    it('plan D34: Up and Down with the menu open never refine the held capture, nor reach the hover', async () => {
      const id = await confirmed(h)
      const summary = h.pick.capture!.summary()
      const eventsBefore = h.events.length
      const sentBefore = h.page.cdp.sent.length
      h.pick.refine('parent')
      h.pick.refine('child')
      await settle()
      expect(h.events.slice(eventsBefore).filter((e) => e.kind === 'refined' || e.kind === 'highlight' || e.kind === 'note')).toEqual([])
      expect(h.page.cdp.sent.slice(sentBefore).filter((c) => c.method === 'Runtime.callFunctionOn')).toEqual([])
      expect(h.pick.capture?.id).toBe(id)
      expect(h.pick.capture!.summary()).toEqual(summary)
    })

    it('maps each close reason to the routing and releases the capture', async () => {
      const id = await confirmed(h)
      expect(h.pick.close('other', 'esc')).toBe(false)
      expect(h.pick.close(id, 'sent')).toBe(true)
      expect(h.routing.dispatched.at(-1)).toEqual({ type: 'sent', now: h.clock.now(), doubleClickMs: 500 })
      expect(h.pick.capture).toBeNull()
    })

    it('keeps the capture for an open dialog after the page navigated, then releases it at close (025-FR-053)', async () => {
      const id = await confirmed(h)
      h.routing.dispatch({ type: 'dialogOpen' })
      h.contents.emit('did-navigate')
      await settle()
      expect(h.events.at(-1)).toMatchObject({ kind: 'ended', reason: 'pageChanged', navigation: 'reload' })
      expect(h.pick.capture?.afterNavigation).toBe('reload')
      h.pick.close(id, 'cancel')
      expect(h.pick.capture).toBeNull()
    })

    it('a reload marks reload, another URL marks elsewhere (plan D32)', async () => {
      const id = await confirmed(h)
      h.routing.dispatch({ type: 'dialogOpen' })
      h.contents.emit('did-navigate', {}, 'https://app.test/#section')
      await settle()
      expect(h.pick.capture?.afterNavigation).toBe('reload')
      h.pick.close(id, 'cancel')

      const t = pickHarness()
      const other = await confirmed(t)
      t.routing.dispatch({ type: 'dialogOpen' })
      t.contents.url = 'https://app.test/other'
      t.contents.emit('did-navigate', {}, 'https://app.test/other')
      await settle()
      expect(t.pick.capture?.id).toBe(other)
      expect(t.pick.capture?.afterNavigation).toBe('elsewhere')
      // The renderer hears which: the dialog's banner and Send follow it (plan D32).
      expect(t.events.filter((e) => e.kind === 'ended').at(-1)).toEqual({ tabId: 'tab-1', kind: 'ended', reason: 'pageChanged', navigation: 'elsewhere' })
    })

    it('ends pick mode with the page-changed reason when the page navigates under the open menu (025-FR-053)', async () => {
      await confirmed(h)
      h.contents.emit('did-navigate')
      await settle()
      expect(h.events.filter((e) => e.kind === 'ended').at(-1)).toMatchObject({ kind: 'ended', reason: 'pageChanged' })
    })

    it('ends pick mode on a new document with the navigated reason when nothing is held', async () => {
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      h.contents.emit('did-navigate')
      await settle()
      expect(h.events.at(-1)).toEqual({ tabId: 'tab-1', kind: 'ended', reason: 'navigated' })
      expect(h.pick.isActive).toBe(false)
    })

    it('ignores a new document outside pick mode', async () => {
      h.contents.emit('did-navigate')
      await settle()
      expect(kinds(h)).toEqual([])
    })
  })

  describe('Pick this element (025-FR-057)', () => {
    it('hit-tests at the menu point (page view px, zoom included) and captures that element at once', async () => {
      h.contents.zoom = 2
      await h.pick.pickAt({ x: 50, y: 44 })
      await settle()
      expect(h.pick.isActive).toBe(true)
      expect(h.pick.capture?.entry.name.id).toBe('save')
      expect(h.pick.capture?.moment.pickPoint).toEqual({ x: 25, y: 22 })
      // The capture records CSS px; the renderer opens the menu at the point in page view DIP (plan D12).
      expect(h.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: { x: 50, y: 44 } })
      expect(h.state().surface).toBe('menu')
    })

    it('#497 divides the menu point by the page zoom times the shrink-to-fit scale', async () => {
      const scaled = pickHarness({ fitScale: 0.5 })
      scaled.contents.zoom = 2
      await scaled.pick.pickAt({ x: 25, y: 22 })
      await settle()
      expect(scaled.pick.capture?.entry.name.id).toBe('save')
      expect(scaled.pick.capture?.moment.pickPoint).toEqual({ x: 25, y: 22 })
      // Back in view DIP for the menu: the point it was asked at.
      expect(scaled.events.find((e) => e.kind === 'captured')).toMatchObject({ pickPoint: { x: 25, y: 22 } })
    })

    it('works with pick mode off, where the session refuses the DOM domain until pick mode turns it on', async () => {
      h.page.cdp.gatePickDomains = true
      expect(h.pick.isActive).toBe(false)
      await h.pick.pickAt({ x: 25, y: 22 })
      await settle()
      expect(h.pick.isActive).toBe(true)
      expect(h.pick.capture?.entry.name.id).toBe('save')
      expect(h.state().surface).toBe('menu')
    })

    it('turns pick mode back off when the point hits nothing and pick mode was off', async () => {
      h.page.cdp.gatePickDomains = true
      await h.pick.pickAt({ x: 5000, y: 5000 })
      await settle()
      expect(h.pick.isActive).toBe(false)
      expect(h.pick.capture).toBeNull()
      expect(h.page.cdp.disabled).toBe(h.page.cdp.enabled)
    })

    it('turns pick mode back off, its click guard lifted, when the routing refuses the pick and pick mode was off (#530)', async () => {
      h.routing.dispatch({ type: 'pageLoaded', loaded: false })
      await h.pick.pickAt({ x: 25, y: 22 })
      await settle()
      expect(h.state().pick).toBe(false)
      expect(h.pick.isActive).toBe(false)
      expect(h.pick.capture).toBeNull()
      expect(h.contents.scripts.filter((s) => s.worldId === SELECTION_CLEAR_WORLD_ID).map((s) => s.code)).toEqual([CLICK_GUARD_SCRIPT, CLICK_UNGUARD_SCRIPT])
    })

    it('does nothing over nothing, on a detached session, or after dispose', async () => {
      await h.pick.pickAt({ x: 5000, y: 5000 })
      h.page.cdp.attached = false
      await h.pick.pickAt({ x: 35, y: 30 })
      h.page.cdp.attached = true
      h.pick.dispose()
      await h.pick.pickAt({ x: 35, y: 30 })
      await settle()
      expect(h.pick.capture).toBeNull()
      expect(h.routing.dispatched.filter((e) => e.type === 'contextMenuPick')).toEqual([])
    })
  })

  it('dispose removes every listener and sends nothing more', async () => {
    await hovering(h)
    h.pick.dispose()
    h.pick.dispose()
    expect(h.contents.listenerCount('before-mouse-event')).toBe(0)
    expect(h.page.cdp.listenerCount('protocolEvent')).toBe(0)
    const count = h.events.length
    h.contents.mouse('mouseMove', 25, 22)
    await settle()
    expect(h.events.length).toBe(count)
  })

  it('lists the targets its session holds (the test hook)', () => {
    expect(h.pick.attachedTargets().map((t) => t.sessionKey)).toEqual(['', 'S1'])
  })

  describe('Erfana’s band (ADR 0007 decision 6, amended 2026-11-05)', () => {
    function withBand() {
      const log: string[] = []
      const surface = {
        draw: vi.fn(() => log.push('draw')),
        hide: vi.fn(() => log.push('hide')),
        destroy: vi.fn(() => log.push('destroy'))
      }
      const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 800, height: 600 }, view: { x: 0, y: 0, width: 800, height: 600 }, zoom: 1 }) })
      return { h: pickHarness({ band }), surface, log }
    }

    it('outlines the hovered element on the band, with no engine overlay command', async () => {
      const { h, surface } = withBand()
      await hovering(h)
      expect(surface.draw).toHaveBeenCalledTimes(1)
      expect(h.page.cdp.calls('Overlay.highlightQuad')).toEqual([])
      expect(h.pick.highlight.band?.strips.length).toBeGreaterThan(0)
    })

    it('025-AC-034 hides the band before the screenshot is taken', async () => {
      const { h, log } = withBand()
      await hovering(h)
      h.contents.onScript = () => log.push('paint wait')
      h.routing.dispatch({ type: 'enter', now: h.clock.now() })
      await settle()
      expect(h.contents.captures).toBe(1)
      expect(log.indexOf('hide')).toBeGreaterThan(-1)
      expect(log.indexOf('hide')).toBeLessThan(log.indexOf('paint wait'))
    })

    it('a wheel ends the hover outline at once; it comes back only when the pointer really moves (owner UAT 2026-12-16)', async () => {
      const { h, surface } = withBand()
      await hovering(h)
      h.contents.mouse('mouseWheel', 35, 30)
      expect(surface.hide).toHaveBeenCalledTimes(1)
      await settle()
      expect(h.pick.highlight.record).toBeNull()
      expect(h.events.at(-1)).toMatchObject({ kind: 'highlight', label: null })
      // The wheel is still, and the engine reports the pointer where it already was: nothing is outlined.
      h.clock.advance(SCROLL_SETTLE_MS)
      h.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(surface.draw).toHaveBeenCalledTimes(1)
      h.contents.mouse('mouseMove', 36, 30)
      await settle()
      expect(surface.draw).toHaveBeenCalledTimes(2)
    })

    it('a real move while the page scrolls is hit-tested once the wheel is still', async () => {
      const { h, surface } = withBand()
      await hovering(h)
      h.contents.mouse('mouseWheel', 35, 30)
      h.contents.mouse('mouseMove', 36, 30)
      h.contents.mouse('mouseWheel', 36, 30)
      await settle()
      expect(surface.draw).toHaveBeenCalledTimes(1)
      h.clock.advance(SCROLL_SETTLE_MS)
      await settle()
      expect(surface.draw).toHaveBeenCalledTimes(2)
    })

    it('hides the band when the page navigates and at pick end, and closes it with the tab', async () => {
      const { h, surface } = withBand()
      await hovering(h)
      h.contents.emit('did-navigate')
      expect(surface.hide).toHaveBeenCalledTimes(1)
      await hovering(h, 36, 30)
      h.routing.dispatch({ type: 'pickButton' })
      await settle()
      expect(h.pick.isActive).toBe(false)
      expect(surface.hide).toHaveBeenCalledTimes(2)
      h.pick.dispose()
      expect(surface.destroy).toHaveBeenCalledTimes(1)
    })
  })
})
