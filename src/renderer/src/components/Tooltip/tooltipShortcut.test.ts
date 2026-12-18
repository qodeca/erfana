// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { splitShortcut, tooltipBubbleText } from './tooltipShortcut'

describe('splitShortcut (QG-9 D-b)', () => {
  it.each([
    ['Find in page (⌘F)', 'Find in page', '⌘F'],
    ['Back (⌘[)', 'Back', '⌘['],
    ['Zoom in (⌘+)', 'Zoom in', '⌘+'],
    ['Case sensitive (⌥⌘C)', 'Case sensitive', '⌥⌘C'],
    ['Find (Ctrl+F)', 'Find', 'Ctrl+F'],
    ['Zoom in (Ctrl++)', 'Zoom in', 'Ctrl++'],
    ['Search (Ctrl+Shift+F)', 'Search', 'Ctrl+Shift+F'],
    ['DevTools (F12)', 'DevTools', 'F12']
  ])('takes the shortcut off "%s"', (line, text, shortcut) => {
    expect(splitShortcut(line)).toEqual({ text, shortcuts: [shortcut] })
  })

  it('takes alternative shortcuts off as one chip each – Reload on Windows and Linux', () => {
    expect(splitShortcut('Reload (Ctrl+R or F5)')).toEqual({ text: 'Reload', shortcuts: ['Ctrl+R', 'F5'] })
  })

  it.each([
    'Restart terminal',
    'Page width (Phone)',
    'Back – no earlier page',
    '(⌘F)',
    'Reload (⌘R) now',
    'Open (2 tabs)',
    'Reload (Ctrl+R or later)',
    'Open (this or that)'
  ])('leaves "%s" as words', (line) => {
    expect(splitShortcut(line)).toEqual({ text: line, shortcuts: [] })
  })
})

describe('tooltipBubbleText', () => {
  it('is what the bubble holds: the words, a space, the shortcut – line by line', () => {
    expect(tooltipBubbleText('Find in page (⌘F)')).toBe('Find in page ⌘F')
    expect(tooltipBubbleText('Select mode (⌘E)\nPick an element')).toBe('Select mode ⌘E\nPick an element')
    expect(tooltipBubbleText('Restart terminal')).toBe('Restart terminal')
    expect(tooltipBubbleText('Reload (Ctrl+R or F5)')).toBe('Reload Ctrl+R or F5')
  })
})
