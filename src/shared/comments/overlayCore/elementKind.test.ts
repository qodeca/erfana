// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's kind word (#530 "The HTML preview": its kind and its name).
 */
import { describe, expect, it } from 'vitest'
import { HTML_DEFAULT_KIND, htmlKindWord } from './elementKind'

describe('htmlKindWord (#530 "The HTML preview")', () => {
  it.each([
    ['button', 'Button'],
    ['a', 'Link'],
    ['p', 'Paragraph'],
    ['img', 'Image'],
    ['svg', 'Image'],
    ['ul', 'List'],
    ['ol', 'List'],
    ['li', 'List item'],
    ['table', 'Table'],
    ['tr', 'Table row'],
    ['td', 'Table cell'],
    ['th', 'Table cell'],
    ['section', 'Section'],
    ['article', 'Article'],
    ['nav', 'Navigation'],
    ['form', 'Form'],
    ['select', 'Dropdown'],
    ['textarea', 'Text area'],
    ['blockquote', 'Block quote'],
    ['pre', 'Code block'],
    ['iframe', 'Section']
  ])('names <%s> a %s', (tag, kind) => {
    expect(htmlKindWord(tag)).toBe(kind)
  })

  it.each([1, 2, 3, 4, 5, 6])('names <h%i> by its level, as the Markdown Preview does', level => {
    expect(htmlKindWord(`h${level}`)).toBe(`H${level} heading`)
  })

  it('reads the tag in any case', () => {
    expect(htmlKindWord('BUTTON')).toBe('Button')
    expect(htmlKindWord('H3')).toBe('H3 heading')
  })

  it.each([
    [undefined, 'Text field'],
    ['', 'Text field'],
    ['email', 'Text field'],
    ['PASSWORD', 'Text field'],
    ['submit', 'Button'],
    ['image', 'Button'],
    ['checkbox', 'Checkbox'],
    ['radio', 'Radio button'],
    ['range', 'Slider'],
    ['date', 'Field'],
    ['nonsense', 'Field']
  ])('names <input type=%j> a %s', (type, kind) => {
    expect(htmlKindWord('input', { type })).toBe(kind)
  })

  it('lets a known role win over the tag, and ignores one it does not know', () => {
    expect(htmlKindWord('div', { role: 'button' })).toBe('Button')
    expect(htmlKindWord('span', { role: ' LINK  extra' })).toBe('Link')
    expect(htmlKindWord('div', { role: 'navigation' })).toBe('Navigation')
    expect(htmlKindWord('button', { role: 'presentation' })).toBe('Button')
    expect(htmlKindWord('p', { role: 'made-up' })).toBe('Paragraph')
    expect(htmlKindWord('p', { role: null })).toBe('Paragraph')
  })

  it('names role="heading" by aria-level, level 2 when it is missing or out of range', () => {
    expect(htmlKindWord('div', { role: 'heading', level: '4' })).toBe('H4 heading')
    expect(htmlKindWord('div', { role: 'heading' })).toBe('H2 heading')
    expect(htmlKindWord('div', { role: 'heading', level: '9' })).toBe('H2 heading')
    expect(htmlKindWord('div', { role: 'heading', level: '1.5' })).toBe('H2 heading')
  })

  it('calls anything else a Section, and never echoes what it was given', () => {
    expect(HTML_DEFAULT_KIND).toBe('Section')
    for (const tag of ['div', 'span', 'em', 'custom-element', '<b>evil</b>', '', 'constructor', '__proto__', 'toString']) {
      expect(htmlKindWord(tag)).toBe('Section')
    }
    expect(htmlKindWord('div', { role: 'constructor' })).toBe('Section')
  })
})
