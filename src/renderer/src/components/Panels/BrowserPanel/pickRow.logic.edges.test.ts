// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The edges of the browser label's words (#530): forms the main suite does not reach. */
import { describe, expect, it } from 'vitest'
import { NOTE_TEXT, browserLabelForms, targetParts, type BrowserLabelInput } from './pickRow.logic'

const base: BrowserLabelInput = { on: true, held: false, place: 'page', note: null, capturing: false, hover: null }

describe('targetParts – edges', () => {
  it('keeps a label that starts with its id or class whole, and parts one with no size', () => {
    expect(targetParts('#main')).toEqual({ name: '#main' })
    expect(targetParts('.card 10 × 10')).toEqual({ name: '.card', size: '10 × 10' })
    expect(targetParts('a.b')).toEqual({ name: 'a', classes: ['b'] })
    expect(targetParts('a#x')).toEqual({ name: 'a', id: 'x', classes: [] })
  })
})

describe('browserLabelForms – a note without a short form', () => {
  it('uses the full note for both forms', () => {
    const forms = browserLabelForms({ ...base, note: 'topOfPage' })
    expect(forms[0]).toContain(NOTE_TEXT.topOfPage.slice(1))
    expect(forms.every(form => form.endsWith('Esc to leave'))).toBe(true)
  })

  it('ignores an empty hover label', () => {
    expect(browserLabelForms({ ...base, hover: '' })[0]).toBe('Select mode · Esc to leave')
  })
})
