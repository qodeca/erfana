// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A menu pick's prompt facts (#509, plan D18, QG-4b M4, M22): the DOM path's
 * shape, the escaping of ids and classes, the caps and the cut flag.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { CommentPromptFactsSchema } from '../../shared/ipc/preview-comment-schema'
import { DOM_PATH_PATTERN, PROMPT_FACTS_DOM_PATH_MAX_CHARS, PROMPT_FACTS_OUTER_HTML_MAX_CHARS } from './constants'
import { domPathOf, promptFactsOf } from './promptFacts'

/** `CSS.escape` as CSSOM specifies it (jsdom has none). */
function cssEscape(value: string): string {
  const first = value.charCodeAt(0)
  if (value.length === 1 && first === 0x2d) return '\\' + value
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    const digit = code >= 0x30 && code <= 0x39
    if (code === 0) out += '\u{FFFD}'
    else if ((code >= 0x1 && code <= 0x1f) || code === 0x7f || (i === 0 && digit) || (i === 1 && digit && first === 0x2d)) out += '\\' + code.toString(16) + ' '
    else if (code >= 0x80 || code === 0x2d || code === 0x5f || digit || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) out += value.charAt(i)
    else out += '\\' + value.charAt(i)
  }
  return out
}

/** Serve `html` as the body and return the element `#target` or the first match of `selector`. */
function page(html: string, selector = '[data-target]'): Element {
  document.body.innerHTML = html
  return document.querySelector(selector) as Element
}

/** Every path a test builds must be one main accepts. */
function accepted(domPath: string): boolean {
  return CommentPromptFactsSchema.safeParse({ domPath, outerHtml: '' }).success
}

/** The frame's `CSS`, swapped by one test and put back after each. */
type FrameCss = { CSS?: { escape?: (ident: string) => string } }
const frame = document.defaultView as unknown as FrameCss
const originalCss = frame.CSS

afterEach(() => {
  document.body.innerHTML = ''
  frame.CSS = originalCss
})

describe('domPathOf', () => {
  it('M22 writes tag:nth-of-type(n) steps from the document element down, with the id and classes', () => {
    const target = page('<div></div><div id="main" class="card big"><p></p><p data-target></p></div>')
    expect(domPathOf(target.parentElement!, cssEscape)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > div#main.card.big:nth-of-type(2)')
    expect(domPathOf(target, cssEscape)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > div#main.card.big:nth-of-type(2) > p:nth-of-type(2)')
    expect(accepted(domPathOf(target, cssEscape)!)).toBe(true)
  })

  it('M22 escapes ids and classes with CSS.escape, and keeps the result one main accepts', () => {
    const target = page('<span data-target id="1st" class="a:b c&gt;d ünï [x]">x</span>')
    const path = domPathOf(target, cssEscape)!
    expect(path.endsWith('span#\\31 st.a\\:b.c\\>d.ünï.\\[x\\]:nth-of-type(1)')).toBe(true)
    expect(accepted(path)).toBe(true)
  })

  it('a separator forged in a class stays inside its step', () => {
    const target = page('<i data-target class="x > html:nth-of-type(1)"></i>')
    const path = domPathOf(target, cssEscape)!
    expect(path.split(' > ')).toHaveLength(3)
    expect(path).toContain('.\\>.html\\:nth-of-type\\(1\\)')
    expect(accepted(path)).toBe(true)
  })

  it('an id or class main would refuse (a bidi override, a line separator) drops that step to its tag and place', () => {
    for (const bad of ['a\u{202E}b', 'a\u{2028}b', 'a\u{85}b']) {
      const target = page('<b data-target></b>')
      target.className = bad
      const path = domPathOf(target, cssEscape)!
      expect(path.endsWith(' > b:nth-of-type(1)')).toBe(true)
      expect(accepted(path)).toBe(true)
    }
  })

  it('without CSS.escape the steps carry no id or classes', () => {
    const target = page('<p id="x" class="y" data-target></p>')
    expect(domPathOf(target, null)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p:nth-of-type(1)')
  })

  it("uses the frame's own CSS.escape by default, and none when the frame has none", () => {
    const target = page('<p id="1x" data-target></p>')
    frame.CSS = { escape: cssEscape }
    expect(domPathOf(target)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p#\\31 x:nth-of-type(1)')
    expect(promptFactsOf(target)?.domPath).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p#\\31 x:nth-of-type(1)')
    frame.CSS = {}
    expect(domPathOf(target)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p:nth-of-type(1)')
    frame.CSS = undefined
    expect(domPathOf(target)).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p:nth-of-type(1)')
  })

  it('fits the cap: ancestors lose their classes first, outermost first', () => {
    const long = 'k'.repeat(200)
    const target = page('<section class="' + long + '"><div class="' + long + '"><em data-target class="leaf"></em></div></section>')
    const path = domPathOf(target, cssEscape)!
    expect(path.length).toBeLessThanOrEqual(PROMPT_FACTS_DOM_PATH_MAX_CHARS)
    expect(path).toBe('html:nth-of-type(1) > body:nth-of-type(1) > section:nth-of-type(1) > div.' + long + ':nth-of-type(1) > em.leaf:nth-of-type(1)')
  })

  it('fits the cap: then the outermost steps go', () => {
    const target = page('<div>'.repeat(40) + '<em data-target class="leaf"></em>' + '</div>'.repeat(40))
    const path = domPathOf(target, cssEscape)!
    expect(path.length).toBeLessThanOrEqual(PROMPT_FACTS_DOM_PATH_MAX_CHARS)
    expect(path.startsWith('div:nth-of-type(1)')).toBe(true)
    expect(path.endsWith(' > em.leaf:nth-of-type(1)')).toBe(true)
    expect(accepted(path)).toBe(true)
  })

  it('fits the cap: last, the element itself loses its id and classes', () => {
    const target = page('<em data-target></em>')
    target.className = 'c'.repeat(PROMPT_FACTS_DOM_PATH_MAX_CHARS)
    expect(domPathOf(target, cssEscape)).toBe('em:nth-of-type(1)')
  })

  it('names nothing for a tag main would refuse', () => {
    const target = document.createElement('a_b')
    document.body.appendChild(target)
    expect(domPathOf(target, cssEscape)).toBeUndefined()
    expect(promptFactsOf(target, cssEscape)).toBeUndefined()
  })

  it('stays linear on a long hostile class list (no catastrophic backtracking)', () => {
    const target = page('<p data-target></p>')
    target.className = Array.from({ length: 200 }, (_, i) => 'a'.repeat(i % 7) + '\\').join(' ')
    const started = performance.now()
    domPathOf(target, cssEscape)
    expect(DOM_PATH_PATTERN.test('p' + '.a'.repeat(250) + ':nth-of-type(x)')).toBe(false)
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe('promptFactsOf', () => {
  it('M4 carries the DOM path and the outer HTML, uncut', () => {
    const target = page('<p data-target class="lead">Hi</p>')
    const facts = promptFactsOf(target, cssEscape)
    expect(facts).toEqual({ domPath: 'html:nth-of-type(1) > body:nth-of-type(1) > p.lead:nth-of-type(1)', outerHtml: '<p data-target="" class="lead">Hi</p>' })
    expect(CommentPromptFactsSchema.safeParse(facts).success).toBe(true)
  })

  it('cuts the outer HTML at the cap and flags the cut', () => {
    const target = page('<p data-target>' + 'x'.repeat(PROMPT_FACTS_OUTER_HTML_MAX_CHARS) + '</p>')
    const facts = promptFactsOf(target, cssEscape)!
    expect(facts.outerHtml).toHaveLength(PROMPT_FACTS_OUTER_HTML_MAX_CHARS)
    expect(facts.cut).toBe(true)
    expect(CommentPromptFactsSchema.safeParse(facts).success).toBe(true)
  })

  it('never splits a surrogate pair at the cut', () => {
    const lead = '<p data-target="">'
    const target = page(lead + 'x'.repeat(PROMPT_FACTS_OUTER_HTML_MAX_CHARS - lead.length - 1) + '\u{1F600}' + '</p>')
    const facts = promptFactsOf(target, cssEscape)!
    expect(facts.outerHtml).toHaveLength(PROMPT_FACTS_OUTER_HTML_MAX_CHARS - 1)
    expect(facts.cut).toBe(true)
  })

  it('keeps HTML exactly at the cap uncut', () => {
    const lead = '<p data-target="">'
    const target = page(lead + 'x'.repeat(PROMPT_FACTS_OUTER_HTML_MAX_CHARS - lead.length - 4) + '</p>')
    const facts = promptFactsOf(target, cssEscape)!
    expect(facts.outerHtml).toHaveLength(PROMPT_FACTS_OUTER_HTML_MAX_CHARS)
    expect(facts).not.toHaveProperty('cut')
  })
})
