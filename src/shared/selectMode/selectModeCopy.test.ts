// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode's shared words (#507; plan D20, D24, D26).
 */
import { describe, expect, it } from 'vitest'
import {
  ANNOUNCE_OFF,
  ANNOUNCE_ON,
  KEY_MOVE_END_TEXT,
  SELECT_MODE_NAME,
  disabledReason,
  selectLabelShortenings,
  selectModeLabel,
  sentAnnouncement,
  toggleTooltip,
  type SelectModeDisabledKind
} from './selectModeCopy'

describe('selectModeCopy', () => {
  it('drops control and format characters a page put in an id or class name (#530 QG-7 S5)', () => {
    // A bidi override, a zero-width space, ESC, a line break and a line separator, all page-written.
    const forms = selectLabelShortenings({
      place: 'page',
      target: { name: 'article', id: 'ma\u202ein', classes: ['ca\u200brd', '\u001b[31mred', 'x\ny\u2028z'], size: '344 × 193' }
    })
    expect(forms[0]).toBe('Select mode · article#main.card.[31mred.xyz 344 × 193 · Esc to leave')
    for (const form of forms) expect(form).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u)
    // A class name that is nothing but such characters drops whole.
    expect(selectLabelShortenings({ place: 'page', target: { name: 'div', classes: ['\u200b'] } })[0]).toBe('Select mode · div · Esc to leave')
  })

  it('names the mode and words the on/off announcements exactly as #507 and #530 (D4: a click selects) do', () => {
    expect(SELECT_MODE_NAME).toBe('Select mode')
    expect(ANNOUNCE_ON).toBe('Select mode on. Click an element to select it, then its … button or Enter for actions. Esc to leave.')
    expect(ANNOUNCE_OFF).toBe('Select mode off.')
  })

  it('words the ends of an Up/Down walk the same in every tab, and the browser\'s Left/Right ends (plan D30, #530)', () => {
    expect(KEY_MOVE_END_TEXT).toEqual({
      topOfPage: 'Top of the page',
      backAtStart: 'Back at the element you started from',
      noChild: 'Nothing inside to select',
      firstSibling: 'First element at this level',
      lastSibling: 'Last element at this level'
    })
    expect(Object.isFrozen(KEY_MOVE_END_TEXT)).toBe(true)
  })

  it('selectModeLabel words each place where the tab can be (#530 "The violet label")', () => {
    expect(selectModeLabel('page')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('menu')).toBe('Esc closes the menu')
    expect(selectModeLabel('out')).toBe('Select mode · click the page to continue')
    expect(selectModeLabel('out', null, { surface: 'browser' })).toBe('Select mode · click the page to continue')
    expect(selectModeLabel('out', null, { surface: 'preview' })).toBe('Select mode · click the preview to continue')
  })

  it('#530: a dialog has no label – it would sit unreadable under the scrim', () => {
    expect(selectModeLabel('dialog')).toBeNull()
    expect(selectModeLabel('dialog', 'Paragraph, line 2')).toBeNull()
  })

  it('#530: a note takes the target\'s place, and the key that gets out stays', () => {
    const note = { text: 'the page moved – click again', short: 'Page moved – click again' }
    expect(selectModeLabel('note', 'article.card', { note })).toBe('Select mode · the page moved – click again · Esc to leave')
  })

  it('selectModeLabel puts the target between the name and the hint, on the page only', () => {
    expect(selectModeLabel('page', 'List item, line 14')).toBe('Select mode · List item, line 14 · Esc to leave')
    expect(selectModeLabel('page', '  ')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('page', '')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('page', { name: 'article', classes: ['card'], size: '344 × 193' })).toBe(
      'Select mode · article.card 344 × 193 · Esc to leave'
    )
    expect(selectModeLabel('menu', 'List item, line 14')).toBe('Esc closes the menu')
  })

  it('selectModeLabel names no key while focus is outside the tab', () => {
    expect(selectModeLabel('out')).not.toMatch(/Esc|Enter|⌘|Ctrl/)
    expect(selectModeLabel('out', null, { surface: 'preview' })).not.toMatch(/Esc|Enter|⌘|Ctrl/)
  })

  it('toggleTooltip names the shortcut, and both chords when the previews pass the second', () => {
    expect(toggleTooltip('⌘E')).toBe('Select mode (⌘E)')
    expect(toggleTooltip('Ctrl+E')).toBe('Select mode (Ctrl+E)')
    expect(toggleTooltip('⌘E', '⌥⌘M')).toBe('Select mode (⌘E or ⌥⌘M)')
    expect(toggleTooltip('Ctrl+E', 'Ctrl+Alt+M')).toBe('Select mode (Ctrl+E or Ctrl+Alt+M)')
    expect(toggleTooltip('Ctrl+E', '')).toBe('Select mode (Ctrl+E)')
  })

  it('sentAnnouncement says what was sent and where', () => {
    expect(sentAnnouncement('Ask', 'Terminal')).toBe('Sent Ask to Terminal')
    expect(sentAnnouncement('Explain', 'zsh – erfana')).toBe('Sent Explain to zsh – erfana')
  })

  it('disabledReason gives every kind a non-empty sentence that names the mode', () => {
    const kinds: readonly SelectModeDisabledKind[] = ['emptyTab', 'notLoaded']
    for (const kind of kinds) {
      expect(disabledReason(kind)).toContain('Select mode')
    }
    expect(disabledReason('emptyTab')).toBe('Load a page to use Select mode')
    expect(disabledReason('notLoaded')).toBe('Select mode – available once the page has loaded')
  })

  it('uses none of the retired pick or comment-mode words', () => {
    const words = [
      ANNOUNCE_ON,
      ANNOUNCE_OFF,
      ...(['page', 'menu', 'out', 'note'] as const).map(p => selectModeLabel(p, 'Paragraph, line 2', { note: { text: 'a note', short: 'note' } }) ?? ''),
      toggleTooltip('⌘E', '⌥⌘M'),
      disabledReason('emptyTab'),
      disabledReason('notLoaded')
    ]
    for (const w of words) expect(w).not.toMatch(/Pick|pick|Picking|Comment mode/)
  })
})
