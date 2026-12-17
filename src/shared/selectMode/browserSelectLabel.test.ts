// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's mode label (#508; #530 "The violet label"). The browser's
 * prompt dialog is the modal dialog every tab uses (#530 slice 6), so a dialog
 * has no label; focus on the toolbar reads as "out" (QG M6). The short forms
 * are `selectLabelShortenings`' (`selectLabelFit.test.ts`).
 */
import { describe, expect, it } from 'vitest'
import { browserSelectLabel, selectLabelShortenings, selectModeLabel, type BrowserSelectPlace } from './selectModeCopy'

const PLACES: readonly BrowserSelectPlace[] = ['page', 'menu', 'dialog', 'out', 'note']

describe('browserSelectLabel', () => {
  it('words the shared places through selectModeLabel, so the tabs cannot drift apart', () => {
    for (const place of PLACES) {
      expect(browserSelectLabel(place)).toBe(selectModeLabel(place, null, { surface: 'browser' }))
    }
  })

  it('#530: a dialog has no label, and focus elsewhere asks for a click on the page', () => {
    expect(browserSelectLabel('dialog')).toBeNull()
    expect(browserSelectLabel('out')).toBe('Select mode · click the page to continue')
  })

  it('uses none of the retired pick words, full or short', () => {
    for (const place of PLACES) {
      for (const form of selectLabelShortenings({ place, surface: 'browser' })) expect(form).not.toMatch(/Pick|pick/)
    }
  })
})
