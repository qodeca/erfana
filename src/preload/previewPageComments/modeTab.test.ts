// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The mode tab's words and its hold after a pick (#530 QG F14, N1, M7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModeTab, PICK_TAB_HOLD_MS } from './modeTab'

describe('ModeTab', () => {
  let clock: number
  let redraw: ReturnType<typeof vi.fn<() => void>>
  let tab: ModeTab

  beforeEach(() => {
    vi.useFakeTimers()
    clock = 1_000
    redraw = vi.fn<() => void>()
    tab = new ModeTab(() => clock, redraw)
  })

  afterEach(() => {
    tab.dispose()
    vi.useRealTimers()
  })

  it('words the outlined target itself when the window sent no forms', () => {
    expect(tab.forms(undefined, 'Section · “one”')).toEqual([
      'Select mode · Section · “one” · Esc to leave',
      'Select · Section · “one” · Esc to leave'
    ])
    expect(tab.forms(undefined, null)).toEqual(['Select mode · Esc to leave', 'Select · Esc to leave'])
  })

  it('QG F14 the window’s forms win over its own (another panel has focus); an empty list draws no tab (M7)', () => {
    const out = ['Select mode · click the preview to continue', 'Select · click the preview to continue']
    expect(tab.forms(out, 'Section · “one”')).toEqual(out)
    expect(tab.forms([], 'Section · “one”')).toEqual([])
  })

  it('N1 a pick holds the tab back until the page shows again', () => {
    tab.hold()
    expect(tab.forms(undefined, 'Section · “one”')).toEqual([])
    expect(tab.forms(['Esc closes the menu'], null)).toEqual([])
    tab.release()
    expect(tab.forms(undefined, null)).toHaveLength(2)
  })

  it('N1 nothing came to cover the page: the tab is back after the hold, with a redraw', () => {
    tab.hold()
    clock += PICK_TAB_HOLD_MS - 1
    vi.advanceTimersByTime(PICK_TAB_HOLD_MS - 1)
    expect(tab.forms(undefined, null)).toEqual([])
    expect(redraw).not.toHaveBeenCalled()
    clock += 1
    vi.advanceTimersByTime(1)
    expect(redraw).toHaveBeenCalledTimes(1)
    expect(tab.forms(undefined, null)).toHaveLength(2)
  })

  it('a second pick restarts the hold, with one timer', () => {
    tab.hold()
    clock += PICK_TAB_HOLD_MS / 2
    vi.advanceTimersByTime(PICK_TAB_HOLD_MS / 2)
    tab.hold()
    clock += PICK_TAB_HOLD_MS / 2
    vi.advanceTimersByTime(PICK_TAB_HOLD_MS / 2)
    expect(tab.forms(undefined, null)).toEqual([])
    expect(redraw).not.toHaveBeenCalled()
    clock += PICK_TAB_HOLD_MS / 2
    vi.advanceTimersByTime(PICK_TAB_HOLD_MS / 2)
    expect(redraw).toHaveBeenCalledTimes(1)
  })

  it('dispose stops the timer', () => {
    tab.hold()
    tab.dispose()
    vi.advanceTimersByTime(PICK_TAB_HOLD_MS)
    expect(redraw).not.toHaveBeenCalled()
  })
})
