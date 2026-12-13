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
  selectModeLabel,
  sentAnnouncement,
  toggleTooltip,
  type SelectModeDisabledKind
} from './selectModeCopy'

describe('selectModeCopy', () => {
  it('names the mode and words the on/off announcements exactly as #507 does', () => {
    expect(SELECT_MODE_NAME).toBe('Select mode')
    expect(ANNOUNCE_ON).toBe('Select mode on. Click or right-click an element, or press Enter, for actions. Esc to leave.')
    expect(ANNOUNCE_OFF).toBe('Select mode off.')
  })

  it('words the ends of an Up/Down walk the same in every tab, and the routing notes match them (plan D30)', () => {
    expect(KEY_MOVE_END_TEXT).toEqual({ topOfPage: 'Top of the page', backAtStart: 'Back at the element you started from' })
    expect(Object.isFrozen(KEY_MOVE_END_TEXT)).toBe(true)
  })

  it('selectModeLabel words each place where focus can be', () => {
    expect(selectModeLabel('page')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('menu')).toBe('Esc closes the menu')
    expect(selectModeLabel('dialog')).toBe('Esc or Cancel closes the dialog')
    expect(selectModeLabel('toolbar')).toBe('Esc returns to the page')
    expect(selectModeLabel('out')).toBe('Select mode · click the page to continue')
  })

  it('selectModeLabel puts the previews\' target between the name and the hint, on the page only', () => {
    expect(selectModeLabel('page', 'List item, line 14')).toBe('Select mode · List item, line 14 · Esc to leave')
    expect(selectModeLabel('page', '  ')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('page', '')).toBe('Select mode · Esc to leave')
    expect(selectModeLabel('menu', 'List item, line 14')).toBe('Esc closes the menu')
  })

  it('selectModeLabel names no key while focus is outside the tab', () => {
    expect(selectModeLabel('out')).not.toMatch(/Esc|Enter|⌘|Ctrl/)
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
      ...(['page', 'menu', 'dialog', 'toolbar', 'out'] as const).map(p => selectModeLabel(p, 'Paragraph, line 2')),
      toggleTooltip('⌘E', '⌥⌘M'),
      disabledReason('emptyTab'),
      disabledReason('notLoaded')
    ]
    for (const w of words) expect(w).not.toMatch(/Pick|pick|Picking|Comment mode/)
  })
})
