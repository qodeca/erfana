// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { movePicker, pickerStepOf, type PickerKeyEvent, type PickerTree } from './pickerKeys'

const press = (key: string, code: string, mods: Partial<PickerKeyEvent> = {}): PickerKeyEvent => ({ key, code, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods })

describe('pickerStepOf (K-25)', () => {
  it.each([
    [press('Tab', 'Tab'), 'next'],
    [press('Tab', 'Tab', { shiftKey: true }), 'previous'],
    [press('ArrowUp', 'ArrowUp', { altKey: true }), 'parent'],
    [press('ArrowDown', 'ArrowDown', { altKey: true }), 'child'],
    // No physical key from the engine: the typed one.
    [press('ArrowDown', '', { altKey: true }), 'child'],
    [press('Enter', 'Enter'), 'open'],
    [press('F10', 'F10', { shiftKey: true }), 'menu'],
    [press('ContextMenu', 'ContextMenu'), 'menu'],
    [press('ContextMenu', 'ContextMenu', { shiftKey: true }), 'menu'],
    [press('Escape', 'Escape'), 'exit'],
    [press('Escape', 'Escape', { shiftKey: true }), null],
    [press('Escape', 'Escape', { altKey: true }), null],
    [press('ContextMenu', 'ContextMenu', { altKey: true }), null],
    [press('Enter', 'Enter', { ctrlKey: true }), null],
    [press('Tab', 'Tab', { metaKey: true }), null],
    [press('Tab', 'Tab', { altKey: true }), null],
    // #507: bare Up and Down change level; Alt+Up and Alt+Down stay as aliases for one release.
    [press('ArrowUp', 'ArrowUp'), 'parent'],
    [press('ArrowDown', 'ArrowDown'), 'child'],
    [press('ArrowUp', ''), 'parent'],
    [press('ArrowUp', 'ArrowUp', { shiftKey: true }), null],
    [press('ArrowDown', 'ArrowDown', { shiftKey: true }), null],
    [press('ArrowDown', 'ArrowDown', { ctrlKey: true }), null],
    [press('ArrowUp', 'ArrowUp', { metaKey: true }), null],
    [press('ArrowLeft', 'ArrowLeft', { altKey: true }), null],
    [press('ArrowUp', 'ArrowUp', { altKey: true, shiftKey: true }), null],
    [press('F10', 'F10'), null],
    [press('F10', 'F10', { shiftKey: true, altKey: true }), null],
    [press('Enter', 'Enter', { shiftKey: true }), null],
    // #530 "Keys": bare Left and Right walk the siblings in all three tabs; Alt+Left/Right stay Back/Forward,
    // Shift+Left/Right extend a selection, Ctrl/Cmd are never the picker's.
    [press('ArrowLeft', 'ArrowLeft'), 'previous'],
    [press('ArrowRight', 'ArrowRight'), 'next'],
    [press('ArrowRight', ''), 'next'],
    [press('ArrowRight', 'ArrowRight', { altKey: true }), null],
    [press('ArrowLeft', 'ArrowLeft', { shiftKey: true }), null],
    [press('ArrowRight', 'ArrowRight', { ctrlKey: true }), null],
    [press('ArrowLeft', 'ArrowLeft', { metaKey: true }), null]
  ])('maps %j to %s', (event, step) => {
    expect(pickerStepOf(event)).toBe(step)
  })
})

/** root > a (a1, a2), b. */
const PARENTS: ReadonlyMap<string, string | null> = new Map([
  ['root', null],
  ['a', 'root'],
  ['b', 'root'],
  ['a1', 'a'],
  ['a2', 'a']
])

const tree: PickerTree<string> = {
  parent: node => PARENTS.get(node) ?? null,
  firstChild: node => [...PARENTS].find(([, parent]) => parent === node)?.[0] ?? null,
  sibling(node, forward) {
    const level = [...PARENTS].filter(([, parent]) => parent === PARENTS.get(node)).map(([name]) => name)
    return level[level.indexOf(node) + (forward ? 1 : -1)] ?? null
  }
}

describe('movePicker (K-4, K-12)', () => {
  it('#530: Left and Right walk the same siblings as Shift+Tab and Tab, and stop at the ends', () => {
    const left = pickerStepOf(press('ArrowLeft', 'ArrowLeft'))
    const right = pickerStepOf(press('ArrowRight', 'ArrowRight'))
    expect(left).toBe('previous')
    expect(right).toBe('next')
    expect(movePicker(tree, 'a', 'next')).toEqual({ target: 'b' })
    expect(movePicker(tree, 'b', 'previous')).toEqual({ target: 'a' })
    expect(movePicker(tree, 'b', 'next')).toEqual({ end: 'last' })
    expect(movePicker(tree, 'a', 'previous')).toEqual({ end: 'first' })
  })

  it('Tab and Shift+Tab stay at the level', () => {
    expect(movePicker(tree, 'a1', 'next')).toEqual({ target: 'a2' })
    expect(movePicker(tree, 'a2', 'previous')).toEqual({ target: 'a1' })
  })

  it('Tab stops at the last of a level, even with a parent that has a next sibling (A-15)', () => {
    expect(movePicker(tree, 'a2', 'next')).toEqual({ end: 'last' })
    expect(movePicker(tree, 'a1', 'previous')).toEqual({ end: 'first' })
  })

  it('Up climbs to the parent; at the top it says so', () => {
    expect(movePicker(tree, 'a2', 'parent')).toEqual({ target: 'a' })
    expect(movePicker(tree, 'a', 'parent')).toEqual({ target: 'root' })
    expect(movePicker(tree, 'root', 'parent')).toEqual({ end: 'top' })
  })

  it('owner decision 2026-12-17: Down is always the first child, never the way Up came', () => {
    // Up from a2 lands on a; Down from a is a1, the first child – not a2 again.
    expect(movePicker(tree, 'a2', 'parent')).toEqual({ target: 'a' })
    expect(movePicker(tree, 'a', 'child')).toEqual({ target: 'a1' })
    expect(movePicker(tree, 'root', 'child')).toEqual({ target: 'a' })
  })

  it('Down with nothing inside says so', () => {
    expect(movePicker(tree, 'b', 'child')).toEqual({ end: 'no-child' })
    expect(movePicker(tree, 'a1', 'child')).toEqual({ end: 'no-child' })
  })
})
