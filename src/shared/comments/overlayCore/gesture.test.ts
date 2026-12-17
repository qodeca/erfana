// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { SELECT_DRAG_MIN_PX, classifyGesture, selectModeClick, selectsOutsideMode, type GesturePoint } from './gesture'

const ORIGIN = { x: 100, y: 100 }

function released(up: GesturePoint, selectionCollapsed = true): ReturnType<typeof classifyGesture> {
  return classifyGesture({ down: ORIGIN, up, selectionCollapsed })
}

describe('gesture (shared overlay core)', () => {
  it('024-AC-001 gesture: a drag selects from 4 px of travel', () => {
    expect(SELECT_DRAG_MIN_PX).toBe(4)
  })

  it('024-AC-001 gesture: a click in place picks', () => {
    expect(released(ORIGIN)).toBe('pick')
  })

  it('024-AC-001 gesture: under 4 px of travel picks, 4 px or more selects', () => {
    expect(released({ x: 103.99, y: 100 })).toBe('pick')
    expect(released({ x: 104, y: 100 })).toBe('select')
    expect(released({ x: 100, y: 96 })).toBe('select')
    expect(released({ x: 70, y: 100 })).toBe('select')
  })

  it('024-AC-001 gesture: travel is the straight-line distance', () => {
    // 2, 3 → 3.61 px; 3, 3 → 4.24 px.
    expect(released({ x: 102, y: 103 })).toBe('pick')
    expect(released({ x: 103, y: 103 })).toBe('select')
    expect(released({ x: 97, y: 97 })).toBe('select')
  })

  it('024-AC-001 gesture: a selection that holds words selects, however short the travel', () => {
    expect(released(ORIGIN, false)).toBe('select')
    expect(released({ x: 101, y: 100 }, false)).toBe('select')
  })

  it('024-AC-001 gesture: a coordinate that is not a number picks', () => {
    expect(released({ x: Number.NaN, y: 100 })).toBe('pick')
  })
})

describe('selectsOutsideMode (differences table D-10)', () => {
  const at = (x: number, y = 0): { x: number; y: number } => ({ x, y })

  it('a drag of the threshold selects; one pixel less does not', () => {
    expect(selectsOutsideMode({ down: at(0), up: at(SELECT_DRAG_MIN_PX), clicks: 1 })).toBe(true)
    expect(selectsOutsideMode({ down: at(0), up: at(SELECT_DRAG_MIN_PX - 1), clicks: 1 })).toBe(false)
  })

  it('a double or triple click selects with no travel', () => {
    expect(selectsOutsideMode({ down: at(5), up: at(5), clicks: 2 })).toBe(true)
    expect(selectsOutsideMode({ down: at(5), up: at(5), clicks: 3 })).toBe(true)
  })

  it('a plain click selects nothing, whatever a script selected on it', () => {
    expect(selectsOutsideMode({ down: at(5), up: at(5), clicks: 1 })).toBe(false)
  })

  it('a coordinate that is not a number makes no distance', () => {
    expect(selectsOutsideMode({ down: at(Number.NaN), up: at(50), clicks: 1 })).toBe(false)
  })
})

describe('selectModeClick (#530 "Click and selection")', () => {
  const at = { x: 10, y: 10 }
  const base = { down: at, up: at, selectionCollapsed: true, selectedAtPress: false, pressedOnSelection: false }

  it('a drag selects and opens nothing, with or without words selected before', () => {
    expect(selectModeClick({ ...base, up: { x: 14, y: 10 } })).toBe('select')
    expect(selectModeClick({ ...base, up: { x: 14, y: 10 }, selectedAtPress: true, pressedOnSelection: true })).toBe('select')
  })

  it('a click with nothing selected opens the menu for the element', () => {
    expect(selectModeClick(base)).toBe('menu')
    expect(selectModeClick({ ...base, up: { x: 13, y: 10 } })).toBe('menu')
  })

  it('a click inside the selection opens the menu for the selection', () => {
    expect(selectModeClick({ ...base, selectedAtPress: true, pressedOnSelection: true, selectionCollapsed: false })).toBe('selection-menu')
  })

  it('a click outside the selection clears it and outlines the element – no menu', () => {
    expect(selectModeClick({ ...base, selectedAtPress: true, pressedOnSelection: false })).toBe('clear')
  })

  it('a double-click that selects a word selects', () => {
    expect(selectModeClick({ ...base, selectionCollapsed: false })).toBe('select')
  })
})
