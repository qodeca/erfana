// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The prompt and comment dialog's words (#530 slice 6, QG L1). */
import { describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ mac: true }))
vi.mock('../../utils/platform', () => ({ isMacOS: () => platform.mac, isWindows: () => !platform.mac }))

import {
  EMPTY_PROMPT_ERROR,
  SEND_LABEL,
  charactersLeft,
  counterText,
  dialogHint,
  fileLine,
  fileLines,
  limitReached,
  promptDialogWords,
  savesInto
} from './dialogWords'

describe('promptDialogWords (QG L1)', () => {
  it('titles the dialog with the action only, keeps its icon, and labels the field per action', () => {
    expect(promptDialogWords({ label: 'Ask', icon: 'message-circle-question-mark' })).toEqual({
      title: 'Ask',
      icon: 'message-circle-question-mark',
      fieldLabel: 'Your question',
      submitLabel: SEND_LABEL,
      hint: '⌘Enter to send · Esc to close',
      emptyError: EMPTY_PROMPT_ERROR
    })
    expect(promptDialogWords({ label: 'Change', icon: 'pencil' }).fieldLabel).toBe('What should change')
    expect(promptDialogWords({ label: 'Prompt', icon: 'square-terminal' }).fieldLabel).toBe('Your prompt')
  })

  it('a template outside the shared actions keeps its own field label, else "Your instruction"', () => {
    expect(promptDialogWords({ label: 'Visualize', icon: 'chart', inputLabel: 'What to draw' }).fieldLabel).toBe('What to draw')
    expect(promptDialogWords({ label: 'Visualize', icon: 'chart' }).fieldLabel).toBe('Your instruction')
    // The shared label wins over a template's own words.
    expect(promptDialogWords({ label: 'Ask', icon: 'x', inputLabel: 'Your input:' }).fieldLabel).toBe('Your question')
  })
})

describe('dialogHint', () => {
  it('names the platform\'s send key and Esc', () => {
    platform.mac = true
    expect(dialogHint('comment')).toBe('⌘Enter to comment · Esc to close')
    platform.mac = false
    expect(dialogHint('reply')).toBe('Ctrl+Enter to reply · Esc to close')
    platform.mac = true
  })
})

describe('counter words', () => {
  it('group thousands the same way on every machine', () => {
    expect(counterText(0, 4000)).toBe('0 / 4,000')
    expect(counterText(3600, 4000)).toBe('3,600 / 4,000')
    expect(charactersLeft(400)).toBe('400 characters left')
    expect(limitReached(4000)).toBe('Character limit reached: 4,000')
  })
})

describe('place words', () => {
  it('name a file, a line, or a range of lines with an en dash', () => {
    expect(savesInto('README.md')).toBe('Saves into README.md.')
    expect(fileLine('index.html', 12)).toBe('index.html, line 12')
    expect(fileLine('index.html', undefined)).toBe('index.html')
    expect(fileLine('index.html', null)).toBe('index.html')
    expect(fileLines('notes.md', 4, 9)).toBe('notes.md, lines 4–9')
    expect(fileLines('notes.md', 4, 4)).toBe('notes.md, line 4')
    expect(fileLines('notes.md', 4, undefined)).toBe('notes.md, line 4')
    expect(fileLines('notes.md', undefined, undefined)).toBe('notes.md')
  })
})
