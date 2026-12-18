// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One key table, both previews (plan step 6; K-4, K-12, K-25, K-6, K-10, K-11,
 * I-17, K-8, K-26, I-25; differences table A-15, 024-NFR-006, 024-AC-029).
 *
 * {@link runPickerKeySuite} presses the picker's keys in the page, and
 * {@link runPanelKeySuite} the panel's keys around it. Neither uses a mouse:
 * every case gets where it starts with keys alone – but for the KEY-3x cases,
 * which are about the keys and the pointer together. The hosts share
 * `overlayCore/pickerKeys`; this proves each one is wired to it.
 *
 * Owner decision 2026-12-17 (#530): a move key moves the SELECTION – the
 * outline and the "…" bubble go to the new element, the old one loses both –
 * and Down is always the first child. With nothing selected the first move key
 * selects what is outlined, which is how every walk here starts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModeLeavePlace, OverlayDriver, OverlayTargetId, PanelKeyDriver, PickerKeyPress } from './overlayDriver'

const TAB: PickerKeyPress = { key: 'Tab', code: 'Tab' }
const SHIFT_TAB: PickerKeyPress = { ...TAB, shift: true }
const ALT_UP: PickerKeyPress = { key: 'ArrowUp', code: 'ArrowUp', alt: true }
const ALT_DOWN: PickerKeyPress = { key: 'ArrowDown', code: 'ArrowDown', alt: true }
/** #507: the level keys are the bare arrows now; Alt+Up and Alt+Down stay as aliases for one release. */
const UP: PickerKeyPress = { key: 'ArrowUp', code: 'ArrowUp' }
const DOWN: PickerKeyPress = { key: 'ArrowDown', code: 'ArrowDown' }
const LEFT: PickerKeyPress = { key: 'ArrowLeft', code: 'ArrowLeft' }
const RIGHT: PickerKeyPress = { key: 'ArrowRight', code: 'ArrowRight' }
const ENTER: PickerKeyPress = { key: 'Enter', code: 'Enter' }
const SHIFT_F10: PickerKeyPress = { key: 'F10', code: 'F10', shift: true }
const MENU_KEY: PickerKeyPress = { key: 'ContextMenu', code: 'ContextMenu' }
const ESCAPE: PickerKeyPress = { key: 'Escape', code: 'Escape' }

/** The keys from the start of the walk – `container`, selected – to each target. */
const WALK: Readonly<Record<OverlayTargetId, readonly PickerKeyPress[]>> = {
  container: [],
  first: [ALT_DOWN],
  inner: [ALT_DOWN, ALT_DOWN],
  second: [ALT_DOWN, TAB],
  long: [ALT_DOWN, TAB, TAB]
}

/** From, key, and where it lands: the same level for Tab, one level for Alt+Up and Alt+Down. */
const MOVES: ReadonlyArray<readonly [OverlayTargetId, string, PickerKeyPress, OverlayTargetId]> = [
  ['first', 'Tab', TAB, 'second'],
  ['second', 'Tab', TAB, 'long'],
  ['long', 'Shift+Tab', SHIFT_TAB, 'second'],
  ['second', 'Shift+Tab', SHIFT_TAB, 'first'],
  ['inner', 'Alt+Up', ALT_UP, 'first'],
  ['second', 'Alt+Up', ALT_UP, 'container'],
  ['first', 'Alt+Down', ALT_DOWN, 'inner'],
  ['container', 'Alt+Down', ALT_DOWN, 'first'],
  ['inner', 'Up', UP, 'first'],
  ['second', 'Up', UP, 'container'],
  ['first', 'Down', DOWN, 'inner'],
  ['container', 'Down', DOWN, 'first'],
  ['first', 'Right', RIGHT, 'second'],
  ['second', 'Right', RIGHT, 'long'],
  ['long', 'Left', LEFT, 'second'],
  ['second', 'Left', LEFT, 'first']
]

/** From, key, and what is said: the picker stays where it is. Tab never climbs out of its level (A-15). */
const ENDS: ReadonlyArray<readonly [OverlayTargetId, string, PickerKeyPress, (kind: string) => string]> = [
  ['long', 'Tab', TAB, kind => `Last ${kind} at this level – Up for the parent.`],
  ['inner', 'Tab', TAB, kind => `Last ${kind} at this level – Up for the parent.`],
  ['first', 'Shift+Tab', SHIFT_TAB, kind => `First ${kind} at this level.`],
  ['inner', 'Shift+Tab', SHIFT_TAB, kind => `First ${kind} at this level.`],
  ['inner', 'Alt+Down', ALT_DOWN, () => 'Nothing inside to select.'],
  ['inner', 'Down', DOWN, () => 'Nothing inside to select.'],
  ['long', 'Right', RIGHT, kind => `Last ${kind} at this level – Up for the parent.`],
  ['first', 'Left', LEFT, kind => `First ${kind} at this level.`]
]

/** Keys the picker leaves alone: they stay the page's, in both previews. */
const NOT_PICKER_KEYS: ReadonlyArray<readonly [string, PickerKeyPress]> = [
  ['Shift+Esc', { ...ESCAPE, shift: true }],
  ['Alt+Esc', { ...ESCAPE, alt: true }],
  ['Ctrl+Esc', { ...ESCAPE, ctrl: true }],
  ['Alt+Menu', { ...MENU_KEY, alt: true }],
  ['Ctrl+Menu', { ...MENU_KEY, ctrl: true }],
  ['Alt+Tab', { ...TAB, alt: true }],
  ['Ctrl+Tab', { ...TAB, ctrl: true }],
  ['Cmd+Tab', { ...TAB, meta: true }],
  ['Shift+Enter', { ...ENTER, shift: true }],
  ['Alt+Enter', { ...ENTER, alt: true }],
  ['Ctrl+Enter', { ...ENTER, ctrl: true }],
  ['F10', { key: 'F10', code: 'F10' }],
  ['Alt+Shift+F10', { ...SHIFT_F10, alt: true }],
  ['Alt+Shift+Up', { ...ALT_UP, shift: true }],
  ['Shift+Up', { ...UP, shift: true }],
  ['Shift+Down', { ...DOWN, shift: true }],
  ['Ctrl+Up', { ...UP, ctrl: true }]
]

/**
 * Run the picker's key table against one host.
 *
 * @param name - The preview, as every case title names it.
 * @param makeDriver - A fresh driver, comment mode off. Called once per test.
 */
export function runPickerKeySuite(name: string, makeDriver: () => OverlayDriver | Promise<OverlayDriver>): void {
  const title = `024-AC-029 (${name}) `

  describe(`the picker's keys – ${name}`, () => {
    let d: OverlayDriver

    beforeEach(async () => {
      d = await makeDriver()
    })

    afterEach(async () => {
      await d.dispose()
    })

    /** The bubble's menu is for `target`: what is selected. Asked with the bubble's own click. */
    const expectSelected = (target: OverlayTargetId): void => {
      expect(d.bubbleShown()).toBe(true)
      d.activateBubble()
      expect(d.picks().at(-1)).toEqual({ kind: d.selectPick, via: 'pointer', target })
    }

    /** Comment mode on from the keyboard, the first move key (it selects what is outlined), and the keys that reach `target`. */
    const walkTo = async (target: OverlayTargetId): Promise<void> => {
      await d.modeOnByKeys()
      expect(d.outlinedTarget()).toBe('container')
      expect(d.bubbleShown()).toBe(false)
      d.pressKey(DOWN)
      expect(d.outlinedTarget()).toBe('container')
      expect(d.bubbleShown()).toBe(true)
      for (const press of WALK[target]) d.pressKey(press)
      expect(d.outlinedTarget()).toBe(target)
    }

    it.each(MOVES)(`${title}KEY-01 from %s, %s moves the selection: the outline and the bubble`, async (from, _key, press, to) => {
      await walkTo(from)
      d.pressKey(press)
      expect(d.outlinedTarget()).toBe(to)
      expect(d.pageSaw()).toEqual([])
      expectSelected(to)
    })

    it.each(ENDS)(`${title}KEY-02 from %s, %s stays and says so`, async (from, _key, press, sentence) => {
      await walkTo(from)
      d.pressKey(press)
      expect(d.outlinedTarget()).toBe(from)
      expect(d.saidAtEnd()).toBe(sentence(d.kinds[from]))
      expectSelected(from)
    })

    it(`${title}KEY-03 Alt+Up at the top says so`, async () => {
      await walkTo('container')
      // The HTML page has one level more, <body>; the Markdown Preview's top is the quote.
      d.pressKey(ALT_UP)
      if (d.saidAtEnd() === null) d.pressKey(ALT_UP)
      expect(d.saidAtEnd()).toBe('Top level – no parent to select.')
    })

    // Owner decision 2026-12-17: Down is always the first child – it no longer goes back the way Up came.
    it.each(
      (['first', 'second', 'long'] as const).flatMap(from => [
        [from, 'Alt+Up, Alt+Down', ALT_UP, ALT_DOWN] as const,
        [from, 'Up, Down', UP, DOWN] as const
      ])
    )(`${title}KEY-04 from %s, %s: Down from the parent is the first child, wherever Up came from`, async (from, _keys, up, down) => {
      await walkTo(from)
      d.pressKey(up)
      expect(d.outlinedTarget()).toBe('container')
      d.pressKey(down)
      expect(d.outlinedTarget()).toBe('first')
      expect(d.pageSaw()).not.toContain('keydown')
      expectSelected('first')
    })

    it(`${title}KEY-05 Down keeps no way back over two levels either, and the selection ends where the keys did`, async () => {
      await walkTo('second')
      d.pressKey(UP)
      d.pressKey(DOWN)
      d.pressKey(DOWN)
      expect(d.outlinedTarget()).toBe('inner')
      d.pressKey(ALT_UP)
      d.pressKey(TAB)
      expect(d.outlinedTarget()).toBe('second')
      expectSelected('second')
    })

    it.each(NOT_PICKER_KEYS)(`${title}KEY-06 %s is not a picker key: the page keeps it`, async (_key, press) => {
      await walkTo('second')
      const before = d.picks().length
      d.pressKey(press)
      expect(d.isModeOn()).toBe(true)
      expect(d.outlinedTarget()).toBe('second')
      expect(d.picks()).toHaveLength(before)
      expect(d.pageSaw()).toContain('keydown')
    })

    /** Enter selects what is outlined and asks for nothing; Enter again opens it (owner decision 7, 2026-12-16). */
    const enterTwice = (): void => {
      const before = d.picks().length
      d.pressKey(ENTER)
      expect(d.picks()).toHaveLength(before)
      d.pressKey(ENTER)
    }

    it(`${title}KEY-07 Enter selects what is outlined, Enter again opens it`, async () => {
      await d.modeOnByKeys()
      expect(d.bubbleShown()).toBe(false)
      enterTwice()
      expect(d.picks().at(-1)).toEqual({ kind: d.selectPick, via: 'keyboard', target: 'container' })
    })

    it(`${title}KEY-07b after a move the new element is the selected one: one Enter opens its menu`, async () => {
      await walkTo('long')
      d.pressKey(ENTER)
      expect(d.picks().at(-1)).toEqual({ kind: d.selectPick, via: 'keyboard', target: 'long' })
    })

    it.each([
      ['Shift+F10', SHIFT_F10],
      ['the Menu key', MENU_KEY]
    ] as const)(`${title}KEY-08 %s asks for the menu on what is outlined`, async (_key, press) => {
      await walkTo('long')
      d.pressKey(press)
      expect(d.picks().at(-1)).toEqual({ kind: 'menu', via: 'keyboard', target: 'long' })
    })

    it.each([
      ['Shift+F10', SHIFT_F10],
      ['the Menu key', MENU_KEY]
    ] as const)(`${title}KEY-24 K-1: outside comment mode %s asks for the menu, with no mouse`, async (_key, press) => {
      d.pressKey(press)
      await vi.waitFor(() => expect(d.keyboardMenuAsked()).toBe(true))
      expect(d.isModeOn()).toBe(false)
    })

    it(`${title}KEY-09 Esc leaves the mode and the page never sees it`, async () => {
      await d.modeOnByKeys()
      d.pressKey(ESCAPE)
      expect(d.isModeOn()).toBe(false)
      expect(d.pageSaw()).not.toContain('keydown')
    })

    it(`${title}KEY-09b Esc takes a selection the keys made away first, then leaves the mode`, async () => {
      await walkTo('second')
      d.pressKey(ESCAPE)
      expect(d.isModeOn()).toBe(true)
      expect(d.bubbleShown()).toBe(false)
      d.pressKey(ESCAPE)
      expect(d.isModeOn()).toBe(false)
      expect(d.pageSaw()).not.toContain('keydown')
    })

    it(`${title}KEY-10 K-6: the keyboard entry starts the picker, outlined, with no key pressed`, async () => {
      await d.modeOnByKeys()
      expect(d.outlinedTarget()).toBe('container')
    })

    // Comment mode from a mouse click: nothing is outlined, and the keys have to start somewhere (K-10).
    it.each([
      ['Enter', ENTER, 'select'],
      ['Shift+F10', SHIFT_F10, 'menu'],
      ['the Menu key', MENU_KEY, 'menu']
    ] as const)(`${title}KEY-11 %s with nothing outlined acts on the start target`, (_key, press, kind) => {
      d.modeOn()
      // Enter selects the start target first; the second asks for what the bubble asks for (#509 D17).
      if (kind === 'select') enterTwice()
      else d.pressKey(press)
      expect(d.picks().at(-1)).toEqual({ kind: kind === 'select' ? d.selectPick : kind, via: 'keyboard', target: 'container' })
    })

    it(`${title}KEY-12 the first Tab with nothing outlined lands on the start target, not past it`, () => {
      d.modeOn()
      d.pressKey(TAB)
      expect(d.outlinedTarget()).toBe('container')
      expectSelected('container')
    })

    // The words' element is where the selection is: the move goes from it, and the new element is selected.
    it(`${title}KEY-13 K-11: after a move away from selected words, Enter opens the element moved to`, async () => {
      d.selectText('second')
      await d.modeOnByKeys()
      expect(d.outlinedTarget()).toBe('second')
      d.pressKey(TAB)
      expect(d.outlinedTarget()).toBe('long')
      d.pressKey(ENTER)
      expect(d.picks().at(-1)).toEqual({ kind: d.selectPick, via: 'keyboard', target: 'long' })
    })

    // The words are what is selected when the mode comes on around them: one Enter opens their menu.
    it(`${title}KEY-14 K-11: with no move, the words' target is what Enter opens`, async () => {
      d.selectText('second')
      await d.modeOnByKeys()
      d.pressKey(ENTER)
      expect(d.picks().at(-1)).toEqual({ kind: d.selectPick, via: 'keyboard', target: 'second' })
    })

    // ---- owner decision 2026-12-17: the keys and the pointer together ----

    it.each([
      ['Up', UP],
      ['Down', DOWN],
      ['Left', LEFT],
      ['Right', RIGHT]
    ] as const)(`${title}KEY-30 with only the hover outline, the first %s selects the outlined element and moves nothing`, (_key, press) => {
      d.modeOn()
      d.hover({ target: 'second' })
      expect(d.bubbleShown()).toBe(false)
      d.pressKey(press)
      expect(d.outlinedTarget()).toBe('second')
      expectSelected('second')
    })

    it(`${title}KEY-31 the press after that moves the selection`, () => {
      d.modeOn()
      d.hover({ target: 'second' })
      d.pressKey(UP)
      d.pressKey(UP)
      expect(d.outlinedTarget()).toBe('container')
      expectSelected('container')
    })

    it(`${title}KEY-32 a click selects, and the arrows move that selection`, () => {
      d.modeOn()
      d.click('first')
      d.pressKey(DOWN)
      expect(d.outlinedTarget()).toBe('inner')
      d.pressKey(UP)
      d.pressKey(RIGHT)
      expect(d.outlinedTarget()).toBe('second')
      expectSelected('second')
    })

    it(`${title}KEY-33 a pointer move after a key move never takes the selection away`, async () => {
      await walkTo('second')
      d.hover({ target: 'first' })
      expectSelected('second')
    })

    it(`${title}KEY-34 the next key moves from the selection, not from where the pointer's outline went`, async () => {
      await walkTo('second')
      d.hover({ target: 'first' })
      d.pressKey(RIGHT)
      expect(d.outlinedTarget()).toBe('long')
      expectSelected('long')
    })

    it(`${title}KEY-35 a click inside a level Up reached selects the element under the pointer`, async () => {
      await walkTo('inner')
      d.pressKey(UP)
      expect(d.outlinedTarget()).toBe('first')
      d.click('inner')
      expect(d.outlinedTarget()).toBe('inner')
      expectSelected('inner')
    })
  })
}

/** Where the step keys and the shortcut are pressed from. */
const CHROME: readonly ModeLeavePlace[] = ['toggle', 'drawer', 'group']

/**
 * The panel's keys around the picker, from wherever focus is.
 *
 * @param name - The preview, as every case title names it.
 * @param makeDriver - A fresh driver on a laid-out panel, comment mode off. Called once per test.
 */
export function runPanelKeySuite(name: string, makeDriver: () => PanelKeyDriver | Promise<PanelKeyDriver>): void {
  const title = `024-AC-029 (${name}) `

  describe(`the panel's keys – ${name}`, () => {
    let d: PanelKeyDriver

    beforeEach(async () => {
      d = await makeDriver()
    })

    afterEach(async () => {
      await d.dispose()
    })

    it.each(CHROME)(`${title}KEY-20 I-25: Alt+F9 with focus on %s opens the comment`, async place => {
      await d.withComment()
      await d.focusOn(place)
      await d.pressStep(place)
      await vi.waitFor(() => expect(d.windowOpen()).toBe(true))
    })

    it.each(CHROME)(`${title}KEY-21 K-26: Alt+F9 on %s with no comment says so`, async place => {
      await d.focusOn(place)
      await d.pressStep(place)
      expect(d.windowOpen()).toBe(false)
      await vi.waitFor(() => expect(d.said()).toBe('No comments to go to.'))
    })

    it(`${title}KEY-22 I-17: the shortcut from the toolbar takes the keyboard into the preview`, async () => {
      await d.focusOn('toggle')
      await d.pressModeKey('toggle')
      expect(d.isModeOn()).toBe(true)
      expect(d.keysInPreview()).toBe(true)
    })

    it(`${title}KEY-23 K-8: Esc in the preview leaves the mode for the toggle`, async () => {
      await d.focusOn('toggle')
      await d.pressModeKey('toggle')
      await d.pressEscapeInPreview()
      expect(d.isModeOn()).toBe(false)
      expect(d.focused()).toBe('toggle')
    })
  })
}
