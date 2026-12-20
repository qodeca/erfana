// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import {
  NOTE_TEXT,
  NOTE_SHORT_TEXT,
  asClause,
  browserLabelForms,
  targetParts,
  type BrowserLabelInput,
  noteDuration,
  pickPlace,
  spokenSize,
  selectPlaceOf,
  type PickPlace
} from './pickRow.logic'
import { STATUS_NOTES } from '../../../../../shared/browser/routingState'
import { browserSelectLabel } from '../../../../../shared/selectMode/selectModeCopy'

describe('pickPlace (025-FR-065)', () => {
  const base = { surface: 'none' as const, pageFocused: false, toolbarFocused: false, menuClosedOnLeave: false }

  it('names the menu or dialog first, then the page, then the toolbar', () => {
    expect(pickPlace({ ...base, surface: 'menu', pageFocused: true })).toBe('menu')
    expect(pickPlace({ ...base, surface: 'dialog', toolbarFocused: true })).toBe('dialog')
    expect(pickPlace({ ...base, surface: 'dialog' })).toBe('outDialog')
    expect(pickPlace({ ...base, pageFocused: true, toolbarFocused: true })).toBe('page')
    expect(pickPlace({ ...base, toolbarFocused: true })).toBe('toolbar')
    expect(pickPlace(base)).toBe('out')
  })

  it('says the menu closed when focus left with it open, until focus is back in the tab', () => {
    expect(pickPlace({ ...base, menuClosedOnLeave: true })).toBe('outMenuClosed')
    expect(pickPlace({ ...base, menuClosedOnLeave: true, pageFocused: true })).toBe('page')
    expect(pickPlace({ ...base, menuClosedOnLeave: true, toolbarFocused: true })).toBe('toolbar')
  })

  it('#530: the dialog is modal, so focus is in it or out of the window – there is no toolbar-with-dialog place', () => {
    expect(pickPlace({ ...base, surface: 'dialog', toolbarFocused: true })).toBe('dialog')
    expect(pickPlace({ ...base, surface: 'dialog', pageFocused: true })).toBe('outDialog')
  })
})

describe('selectPlaceOf (design § Mode label by place, plan D20)', () => {
  it.each<[PickPlace, string | null]>([
    ['page', 'Select mode · Esc to leave'],
    // #530 QG M6: the toolbar is outside the page, as any other part of the window.
    ['toolbar', 'Select mode · click the page to continue'],
    ['menu', 'Esc closes the menu'],
    // #530: a dialog has no label.
    ['dialog', null],
    ['out', 'Select mode · click the page to continue'],
    ['outMenuClosed', 'Select mode · click the page to continue'],
    ['outDialog', 'Select mode · click the page to continue']
  ])('words focus at %s through browserSelectLabel', (place, words) => {
    expect(browserSelectLabel(selectPlaceOf(place))).toBe(words)
  })
})

describe('notes', () => {
  it('#530 every note takes the target\'s place in the label for 4 s', () => {
    for (const note of ['loadAPage', 'moveTheMouse', 'pageChanged', 'pageMoved', 'topOfPage', 'elementGone', 'firstSibling', 'lastSibling'] as const) {
      expect(noteDuration(note)).toBe(4000)
    }
    expect(NOTE_TEXT.pageChanged).toBe('The page changed – select the element again')
    expect(Object.isFrozen(NOTE_TEXT)).toBe(true)
  })

  it('gives the long notes the short forms the label falls back to, each shorter than its note (#530)', () => {
    expect(NOTE_SHORT_TEXT).toEqual({
      moveTheMouse: 'Nothing to select here',
      pageMoved: 'Page moved – click again',
      elementGone: 'Element gone – select again',
      pageChanged: 'Page changed – select again'
    })
    for (const [note, short] of Object.entries(NOTE_SHORT_TEXT)) {
      expect(short.length).toBeLessThan(NOTE_TEXT[note as keyof typeof NOTE_TEXT].length)
    }
    expect(Object.isFrozen(NOTE_SHORT_TEXT)).toBe(true)
  })

  it('#530 shows every note for 4 s now that the notes take the target\'s place in the violet label', () => {
    for (const note of ['loadAPage', 'moveTheMouse', 'pageChanged', 'pageMoved', 'backAtStart', 'elementGone', 'lastSibling'] as const) {
      expect(noteDuration(note)).toBe(4000)
    }
  })

  it('takes every status note\'s duration from main\'s STATUS_NOTES, one source for both processes (A6)', () => {
    for (const [note, { ms }] of Object.entries(STATUS_NOTES)) {
      expect(noteDuration(note as keyof typeof STATUS_NOTES)).toBe(ms)
    }
    expect(noteDuration('pageChanged')).toBe(4000)
  })

  it('words every note as main does: one source for both processes, in Select mode words', () => {
    expect(NOTE_TEXT).toEqual({
      loadAPage: 'Load a page to use Select mode',
      moveTheMouse: 'Nothing to select here yet – move the mouse over the page',
      pageMoved: 'The page moved – click again',
      topOfPage: 'Top of the page',
      backAtStart: 'Back at the element you started from',
      noChild: 'Nothing inside to select',
      firstSibling: 'First element at this level',
      lastSibling: 'Last element at this level',
      elementGone: 'That element is gone – select again',
      pageChanged: 'The page changed – select the element again'
    })
  })
})

describe('spokenSize', () => {
  it('reads the × as "by"', () => {
    expect(spokenSize('101 × 18')).toBe('101 by 18')
    expect(spokenSize('7×9')).toBe('7 by 9')
  })
})

describe('the violet label (#530 "The violet label", browser column)', () => {
  const base: BrowserLabelInput = { on: true, held: false, place: 'page', note: null, capturing: false, hover: null }

  it('splits a hover label into the parts the label drops whole', () => {
    expect(targetParts('article#main.card.wide 344 × 193')).toEqual({ name: 'article', id: 'main', classes: ['card', 'wide'], size: '344 × 193' })
    expect(targetParts('article.card 344 × 193')).toEqual({ name: 'article', classes: ['card'], size: '344 × 193' })
    expect(targetParts('div 10 × 10')).toEqual({ name: 'div', size: '10 × 10' })
    expect(targetParts('svg')).toEqual({ name: 'svg' })
  })

  it('has no label while Select mode is off, or while a dialog is open', () => {
    expect(browserLabelForms({ ...base, on: false })).toEqual([])
    expect(browserLabelForms({ ...base, place: 'dialog', held: true })).toEqual([])
  })

  it('names the outlined element in the browser\'s words, then drops classes, then the id, then shortens "Select mode"', () => {
    expect(browserLabelForms({ ...base, hover: 'article#main.card 344 × 193' })).toEqual([
      'Select mode · article#main.card 344 × 193 · Esc to leave',
      'Select mode · article#main 344 × 193 · Esc to leave',
      'Select mode · article 344 × 193 · Esc to leave',
      'Select · article 344 × 193 · Esc to leave'
    ])
    expect(browserLabelForms(base)[0]).toBe('Select mode · Esc to leave')
  })

  it('a note or "Capturing…" takes the target\'s place, in its short form when needed', () => {
    expect(browserLabelForms({ ...base, hover: 'p 1 × 1', note: 'pageMoved' })).toEqual([
      'Select mode · the page moved – click again · Esc to leave',
      'Select mode · page moved – click again · Esc to leave',
      'Select · page moved – click again · Esc to leave'
    ])
    expect(browserLabelForms({ ...base, capturing: true })[0]).toBe('Select mode · capturing… · Esc to leave')
    // "Page paused" the same way (QG-9 D-c); "Capturing…" wins over it, and it wins over main's note.
    expect(browserLabelForms({ ...base, paused: true, note: 'pageMoved' })[0]).toBe('Select mode · page paused · Esc to leave')
    expect(browserLabelForms({ ...base, paused: true, capturing: true })[0]).toBe('Select mode · capturing… · Esc to leave')
  })

  it('says the menu\'s way out with the menu open, and "click the page" with focus outside or in the toolbar (QG M6)', () => {
    expect(browserLabelForms({ ...base, place: 'menu', held: true })).toEqual(['Esc closes the menu'])
    for (const place of ['toolbar', 'out', 'outMenuClosed'] as const) {
      expect(browserLabelForms({ ...base, place, note: 'pageMoved' })[0]).toBe('Select mode · click the page to continue')
    }
  })

  it('writes a sentence as a clause, leaving an acronym alone', () => {
    expect(asClause('The page moved')).toBe('the page moved')
    expect(asClause('HTML page')).toBe('HTML page')
  })
})
