// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's mode label and its short forms (#508 "Narrow tabs"; design
 * § Mode label by place, UX-02).
 */
import { describe, expect, it } from 'vitest'
import { browserSelectLabel, selectModeLabel, selectModeShortLabel, type BrowserSelectPlace } from './selectModeCopy'

const PLACES: readonly BrowserSelectPlace[] = ['page', 'menu', 'dialog', 'toolbar', 'toolbarDialog', 'out']

describe('browserSelectLabel', () => {
  it('words the shared places through selectModeLabel, so the tabs cannot drift apart', () => {
    for (const place of ['page', 'menu', 'dialog', 'toolbar', 'out'] as const) {
      expect(browserSelectLabel(place)).toBe(selectModeLabel(place))
    }
  })

  it('says Esc returns to the dialog from the toolbar while the browser dialog stays open (UX-02)', () => {
    expect(browserSelectLabel('toolbarDialog')).toBe('Esc returns to the dialog')
  })
})

describe('selectModeShortLabel', () => {
  it('gives every place the short form the design fixes', () => {
    expect(PLACES.map(selectModeShortLabel)).toEqual([
      'Select · Esc',
      'Esc closes menu',
      'Esc closes dialog',
      'Esc to page',
      'Esc to dialog',
      'Select · click page'
    ])
  })

  it('is shorter than the full form at every place, and names a key only where keys reach the tab', () => {
    for (const place of PLACES) {
      expect(selectModeShortLabel(place).length).toBeLessThan(browserSelectLabel(place).length)
    }
    expect(selectModeShortLabel('out')).not.toMatch(/Esc|Enter|⌘|Ctrl/)
  })

  it('uses none of the retired pick words', () => {
    for (const place of PLACES) {
      expect(browserSelectLabel(place)).not.toMatch(/Pick|pick/)
      expect(selectModeShortLabel(place)).not.toMatch(/Pick|pick/)
    }
  })
})
