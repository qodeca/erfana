// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The status bar's order and its narrow-tab steps (#508 "Narrow tabs"; design
 * docs/designs/select-mode/README.md § Browser status bar; QG-4b M11).
 */
import { describe, expect, it } from 'vitest'
import { fitSteps, hoverForms, layoutAt, nextFitLevel, statusItems, type StatusInput, type StatusItemId } from './statusBar.logic'

const NONE: StatusInput = {
  select: null,
  note: null,
  hover: null,
  capture: null,
  held: null,
  preset: null,
  scale: null,
  widthOnly: false,
  zoom: null,
  popupBlocked: false
}

/** Every item at once, the 400px worst case of the design plus the droppable ones. */
const ALL: StatusInput = {
  select: { text: 'Select mode · Esc to leave', short: 'Select · Esc' },
  note: { text: 'The page changed – select the element again', short: 'Page changed – select again' },
  hover: 'button#buy.cta.trial 120 × 40',
  capture: 'paused',
  held: '2 site requests waiting',
  preset: 'Phone landscape, 844px',
  scale: 72,
  widthOnly: true,
  zoom: 125,
  popupBlocked: true
}

const ids = (input: StatusInput, level = 0): StatusItemId[] => layoutAt(statusItems(input), level).map(item => item.id)
const texts = (input: StatusInput, level: number): string[] => layoutAt(statusItems(input), level).map(item => item.text)

describe('statusItems', () => {
  it('is empty when there is nothing to show – the bar stays, empty, at full height', () => {
    expect(statusItems(NONE)).toEqual([])
  })

  it('orders the items as the design lists them, buttons last', () => {
    expect(ids(ALL)).toEqual(['select', 'note', 'hover', 'capture', 'held', 'preset', 'scale', 'widthOnly', 'zoom', 'popup'])
    const items = statusItems(ALL)
    expect(items.filter(item => item.kind === 'button').map(item => item.id)).toEqual(['zoom', 'popup'])
    expect(texts(ALL, 0)).toEqual([
      'Select mode · Esc to leave',
      'The page changed – select the element again',
      'button#buy.cta.trial 120 × 40',
      'Page paused',
      '2 site requests waiting',
      'Phone landscape, 844px',
      '72%',
      'Width only',
      '125%',
      'Pop-up blocked'
    ])
  })

  it('shows each item only when it applies', () => {
    expect(ids({ ...NONE, capture: 'capturing' })).toEqual(['capture'])
    expect(texts({ ...NONE, capture: 'capturing' }, 0)).toEqual(['Capturing…'])
    expect(ids({ ...NONE, hover: '' })).toEqual([])
    expect(ids({ ...NONE, zoom: 90, popupBlocked: true })).toEqual(['zoom', 'popup'])
  })

  it('gives the droppable items their step and the protected ones none (#508 drop order)', () => {
    const rank = Object.fromEntries(statusItems(ALL).map(item => [item.id, item.dropRank]))
    expect(rank).toEqual({ select: null, note: null, hover: 9, capture: null, held: 6, preset: 5, scale: 3, widthOnly: 2, zoom: 4, popup: null })
  })

  it('keeps a short form only where it differs from the full words', () => {
    const items = statusItems({ ...NONE, select: { text: 'Esc closes the menu', short: 'Esc closes the menu' }, capture: 'capturing' })
    expect(items.map(item => item.short)).toEqual([null, null])
  })
})

describe('hoverForms (QG-4b M11)', () => {
  it('sheds class tokens from the end, then the id, keeping tag and size', () => {
    expect(hoverForms('button#buy.cta.trial 120 × 40')).toEqual([
      'button#buy.cta.trial 120 × 40',
      'button#buy.cta 120 × 40',
      'button#buy 120 × 40',
      'button 120 × 40'
    ])
    expect(hoverForms('div.card.card--wide.is-open 320 × 200')).toEqual([
      'div.card.card--wide.is-open 320 × 200',
      'div.card.card--wide 320 × 200',
      'div.card 320 × 200',
      'div 320 × 200'
    ])
  })

  it('has nothing to shed for a bare tag, and leaves a label it cannot read alone', () => {
    expect(hoverForms('main 1280 × 800')).toEqual(['main 1280 × 800'])
    expect(hoverForms('not a label')).toEqual(['not a label'])
  })
})

describe('fitSteps and layoutAt – the narrow tiers (#508, design steps 1–9)', () => {
  it('takes the steps in the design\'s order', () => {
    expect(fitSteps(statusItems(ALL))).toEqual([
      { kind: 'shed' },
      { kind: 'shed' },
      { kind: 'shed' },
      { kind: 'drop', id: 'widthOnly' },
      { kind: 'drop', id: 'scale' },
      { kind: 'drop', id: 'zoom' },
      { kind: 'drop', id: 'preset' },
      { kind: 'drop', id: 'held' },
      { kind: 'icon', id: 'popup' },
      { kind: 'short', id: 'capture' },
      { kind: 'short', id: 'note' },
      { kind: 'short', id: 'select' },
      { kind: 'drop', id: 'hover' }
    ])
  })

  it('lists only the steps whose item is on the bar, so every level draws something new', () => {
    expect(fitSteps(statusItems(NONE))).toEqual([])
    expect(fitSteps(statusItems({ ...NONE, select: ALL.select, hover: 'a 4 × 4' }))).toEqual([
      { kind: 'short', id: 'select' },
      { kind: 'drop', id: 'hover' }
    ])
  })

  it('drops Width only, then the scale, zoom, the width preset and held requests, before anything else changes', () => {
    const items = statusItems(ALL)
    const dropOrder: StatusItemId[] = []
    for (let level = 1; level <= fitSteps(items).length; level++) {
      const before = new Set(ids(ALL, level - 1))
      for (const id of before) if (!ids(ALL, level).includes(id)) dropOrder.push(id)
    }
    expect(dropOrder).toEqual(['widthOnly', 'scale', 'zoom', 'preset', 'held', 'hover'])
  })

  it('never drops the Select label, a note, "Page paused" or pop-up blocked, even at the last level', () => {
    const last = fitSteps(statusItems(ALL)).length
    expect(ids(ALL, last)).toEqual(['select', 'note', 'capture', 'popup'])
    expect(ids({ ...ALL, capture: 'capturing' }, 99)).toContain('capture')
  })

  it('sheds the hover label first, and drops it last of all (M11)', () => {
    expect(texts(ALL, 1)[2]).toBe('button#buy.cta 120 × 40')
    expect(texts(ALL, 3)[2]).toBe('button 120 × 40')
    const last = fitSteps(statusItems(ALL)).length
    expect(ids(ALL, last - 1)).toContain('hover')
    expect(ids(ALL, last)).not.toContain('hover')
  })

  it('shrinks pop-up blocked to its icon, then takes the short forms: Paused, the note, then the Select label (M11)', () => {
    const iconAt = 9
    expect(layoutAt(statusItems(ALL), iconAt - 1).find(item => item.id === 'popup')?.iconOnly).toBe(false)
    expect(layoutAt(statusItems(ALL), iconAt).find(item => item.id === 'popup')?.iconOnly).toBe(true)
    expect(texts(ALL, 10)).toEqual(['Select mode · Esc to leave', 'The page changed – select the element again', 'button 120 × 40', 'Paused', 'Pop-up blocked'])
    expect(texts(ALL, 11)).toEqual(['Select mode · Esc to leave', 'Page changed – select again', 'button 120 × 40', 'Paused', 'Pop-up blocked'])
    expect(texts(ALL, 12)).toEqual(['Select · Esc', 'Page changed – select again', 'button 120 × 40', 'Paused', 'Pop-up blocked'])
    expect(texts(ALL, 13)).toEqual(['Select · Esc', 'Page changed – select again', 'Paused', 'Pop-up blocked'])
  })

  it('marks what is reduced, and clamps a level outside 0 – the step count', () => {
    expect(layoutAt(statusItems(ALL), -3).every(item => !item.reduced)).toBe(true)
    expect(layoutAt(statusItems(ALL), 99)).toEqual(layoutAt(statusItems(ALL), fitSteps(statusItems(ALL)).length))
    expect(layoutAt(statusItems(ALL), 12).filter(item => item.reduced).map(item => item.id)).toEqual(['select', 'note', 'hover', 'capture', 'popup'])
  })
})

describe('nextFitLevel – measured, with room to spare on the way back', () => {
  const base = { level: 2, max: 5, content: 300, room: 400, below: undefined, spare: 8 }

  it('goes one step deeper while the items overflow, and stops at the last step', () => {
    expect(nextFitLevel({ ...base, content: 401 })).toBe(3)
    expect(nextFitLevel({ ...base, level: 5, content: 900 })).toBe(5)
  })

  it('comes one step back only when the level below fits with the spare room left (no flicker at the edge)', () => {
    expect(nextFitLevel({ ...base, below: 392 })).toBe(1)
    expect(nextFitLevel({ ...base, below: 393 })).toBe(2)
    expect(nextFitLevel({ ...base, below: undefined })).toBe(2)
    expect(nextFitLevel({ ...base, level: 0, below: 10 })).toBe(0)
  })
})
