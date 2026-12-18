// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The pure anchor algorithm on plain facts (#530 slice 13, plan T18, QG A7):
 * paths below an ancestor, the absolute structural path main's parse looks
 * up, and the prompts' fitted DOM path. The DOM-reading cases stay with the
 * preload's readers (`domPath.test.ts`, `promptFacts.test.ts`, `picks.test.ts`);
 * the two readers agree in `htmlAnchor.parity.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { DOM_PATH_PATTERN, DOM_PATH_STEP_PATTERN, PROMPT_FACTS_DOM_PATH_MAX_CHARS } from '../promptFacts'
import { bareStep, classTokensOf, documentPathOf, domPathOf, pathBelowOf, type AnchorStep, type DomPathRules } from './htmlAnchor'

const RULES: DomPathRules = {
  maxChars: PROMPT_FACTS_DOM_PATH_MAX_CHARS,
  isStep: step => DOM_PATH_STEP_PATTERN.test(step),
  isPath: path => DOM_PATH_PATTERN.test(path)
}

function step(tag: string, nth = 1, id = '', classes: readonly string[] = []): AnchorStep {
  return { tag, nth, id, classes }
}

/** Identity escaping, enough for plain idents. */
const plain = (ident: string): string => ident

describe('htmlAnchor', () => {
  it('bareStep writes the tag and its place', () => {
    expect(bareStep(step('li', 3))).toBe('li:nth-of-type(3)')
  })

  it('pathBelowOf joins bare steps, outermost first; no steps is the ancestor itself', () => {
    expect(pathBelowOf([])).toBe('')
    expect(pathBelowOf([step('ul'), step('li', 3, 'x', ['a'])])).toBe('ul:nth-of-type(1) > li:nth-of-type(3)')
  })

  it('documentPathOf writes html, head and body bare, as HtmlIndex.pathOf does', () => {
    expect(documentPathOf([])).toBe('')
    expect(documentPathOf([step('html'), step('body'), step('main'), step('button', 2, 'go')])).toBe(
      'html > body > main:nth-of-type(1) > button:nth-of-type(2)'
    )
    expect(documentPathOf([step('html'), step('head'), step('title')])).toBe('html > head > title:nth-of-type(1)')
  })

  it('domPathOf writes id and classes on every step, from the document element down', () => {
    const chain = [step('html'), step('body'), step('div', 2, 'main', ['card', 'big']), step('p', 2)]
    expect(domPathOf(chain, plain, RULES)).toBe(
      'html:nth-of-type(1) > body:nth-of-type(1) > div#main.card.big:nth-of-type(2) > p:nth-of-type(2)'
    )
  })

  it('domPathOf drops ids and classes with no escape, and answers nothing for an empty chain', () => {
    expect(domPathOf([step('html'), step('p', 1, 'x', ['y'])], null, RULES)).toBe('html:nth-of-type(1) > p:nth-of-type(1)')
    expect(domPathOf([], plain, RULES)).toBeNull()
  })

  it('domPathOf falls back to the bare step for an id the step pattern refuses', () => {
    const chain = [step('html'), step('p', 1, 'has space')]
    expect(domPathOf(chain, plain, RULES)).toBe('html:nth-of-type(1) > p:nth-of-type(1)')
  })

  it('domPathOf fits the cap: ancestors lose ids first, then the outermost steps go', () => {
    const long = 'c'.repeat(200)
    const chain = [step('html', 1, long), step('body', 1, long), step('p', 1, 'keep')]
    const path = domPathOf(chain, plain, { ...RULES, maxChars: 80 }) as string
    expect(path).toBe('html:nth-of-type(1) > body:nth-of-type(1) > p#keep:nth-of-type(1)')
    const deep = Array.from({ length: 40 }, (_v, i) => step('div', i + 1))
    const fitted = domPathOf([...deep, step('p', 1, 'last')], plain, RULES) as string
    expect(fitted.length).toBeLessThanOrEqual(PROMPT_FACTS_DOM_PATH_MAX_CHARS)
    expect(fitted.endsWith('p#last:nth-of-type(1)')).toBe(true)
  })

  it('domPathOf answers nothing for a tag the pattern refuses', () => {
    expect(domPathOf([step('svg:circle')], plain, RULES)).toBeNull()
  })

  it('classTokensOf splits on ASCII white space, once each, as classList does', () => {
    expect(classTokensOf('')).toEqual([])
    expect(classTokensOf(' a\tb\nc  a ')).toEqual(['a', 'b', 'c'])
    expect(classTokensOf('x\u00a0y')).toEqual(['x\u00a0y'])
  })
})
