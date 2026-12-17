// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The violet label's shortenings and fit (#530 "The violet label"; plan slice
 * 8 step 1, QG F14): parts leave whole, in a fixed order – the target's class
 * names, then its id, then a note's short form, then "Select mode" becomes
 * "Select"; "Esc to leave" never drops, nothing is cut mid-word, and the first
 * form that fits the measured room wins.
 */
import { describe, expect, it } from 'vitest'
import { SELECT_LABEL_MAX_SHORTENINGS, fitSelectLabel, selectLabelShortenings, type SelectLabelInput } from './selectModeCopy'

const CARD = { name: 'article', id: 'main', classes: ['card', 'wide'], size: '344 × 193' }
const NOTE = { text: 'the page moved – click again', short: 'Page moved – click again' }

/** One width per character: enough to order forms by length. */
const chars = (text: string): number => text.length

describe('selectLabelShortenings', () => {
  it('drops the class names, then the id, then shortens "Select mode" – tag and size stay', () => {
    expect(selectLabelShortenings({ place: 'page', target: CARD })).toEqual([
      'Select mode · article#main.card.wide 344 × 193 · Esc to leave',
      'Select mode · article#main 344 × 193 · Esc to leave',
      'Select mode · article 344 × 193 · Esc to leave',
      'Select · article 344 × 193 · Esc to leave'
    ])
  })

  it('skips a step the target has nothing for', () => {
    expect(selectLabelShortenings({ place: 'page', target: { name: 'div', classes: ['box'], size: '10 × 10' } })).toEqual([
      'Select mode · div.box 10 × 10 · Esc to leave',
      'Select mode · div 10 × 10 · Esc to leave',
      'Select · div 10 × 10 · Esc to leave'
    ])
    expect(selectLabelShortenings({ place: 'page', target: 'H2 heading, line 5' })).toEqual([
      'Select mode · H2 heading, line 5 · Esc to leave',
      'Select · H2 heading, line 5 · Esc to leave'
    ])
    expect(selectLabelShortenings({ place: 'page' })).toEqual(['Select mode · Esc to leave', 'Select · Esc to leave'])
  })

  it('a note takes the target\'s place: its short form gives way before "Select mode" does', () => {
    expect(selectLabelShortenings({ place: 'note', target: CARD, note: NOTE })).toEqual([
      'Select mode · the page moved – click again · Esc to leave',
      'Select mode · Page moved – click again · Esc to leave',
      'Select · Page moved – click again · Esc to leave'
    ])
  })

  it('"out" names the page or the preview, and no key', () => {
    expect(selectLabelShortenings({ place: 'out', surface: 'preview' })).toEqual([
      'Select mode · click the preview to continue',
      'Select · click the preview to continue'
    ])
    expect(selectLabelShortenings({ place: 'out' })[0]).toBe('Select mode · click the page to continue')
  })

  it('the menu has one form, and a dialog none', () => {
    expect(selectLabelShortenings({ place: 'menu', target: CARD })).toEqual(['Esc closes the menu'])
    expect(selectLabelShortenings({ place: 'dialog', target: CARD })).toEqual([])
  })

  it.each<SelectLabelInput>([
    { place: 'page', target: CARD },
    { place: 'page', target: 'Button “Dark mode”' },
    { place: 'note', note: NOTE }
  ])('never drops "Esc to leave", never repeats, never grows, stays within the bound (%o)', input => {
    const forms = selectLabelShortenings(input)
    expect(forms.length).toBeLessThanOrEqual(SELECT_LABEL_MAX_SHORTENINGS)
    expect(new Set(forms).size).toBe(forms.length)
    for (const form of forms) expect(form.endsWith(' · Esc to leave')).toBe(true)
    for (let at = 1; at < forms.length; at += 1) expect(forms[at].length).toBeLessThan(forms[at - 1].length)
  })

  it('never cuts mid-word: every word of a shorter form is a whole word of the full one', () => {
    const forms = selectLabelShortenings({ place: 'page', target: CARD })
    const words = new Set(forms[0].split(/[\s·#.]+/))
    for (const form of forms) for (const word of form.split(/[\s·#.]+/)) expect(words.has(word) || word === 'Select').toBe(true)
  })
})

describe('fitSelectLabel', () => {
  const forms = selectLabelShortenings({ place: 'page', target: CARD })

  it('takes the first form that fits the measured room', () => {
    expect(fitSelectLabel(forms, chars, 1_000)).toBe(forms[0])
    expect(fitSelectLabel(forms, chars, forms[1].length)).toBe(forms[1])
    expect(fitSelectLabel(forms, chars, forms[2].length + 1)).toBe(forms[2])
  })

  it('keeps the shortest form when none fits, and has no label for an empty list', () => {
    expect(fitSelectLabel(forms, chars, 1)).toBe(forms.at(-1))
    expect(fitSelectLabel([], chars, 1_000)).toBeNull()
  })
})
