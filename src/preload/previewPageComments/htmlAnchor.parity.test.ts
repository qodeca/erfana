// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One anchor algorithm, two fact readers (#530 slice 13, plan T18, QG A7):
 * the HTML Preview's preload reads an element's facts from the `Element`
 * (`domPath.ts` `anchorStepsOf`); the built-in browser reads them with the
 * frozen CDP source `PICK_ANCHOR_FACTS`, checked by main
 * (`pickAnchorFacts.ts`). Here both run on the same jsdom document – the CDP
 * source through `new Function`, with the element as `this`, as
 * `Runtime.callFunctionOn` runs it – and must give the same steps, so the
 * same paths, on every element of every fixture.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { PICK_ANCHOR_FACTS } from '../../main/services/browser/cdp/cdpPickFunctions'
import { anchorStepsFromRead } from '../../main/services/browser/pick/pickAnchorFacts'
import { documentPathOf, domPathOf, pathBelowOf } from '../../shared/comments/overlayCore/htmlAnchor'
import { DOM_PATH_PATTERN, DOM_PATH_STEP_PATTERN, PROMPT_FACTS_DOM_PATH_MAX_CHARS } from './constants'
import { anchorStepsOf, pathBelow } from './domPath'

const RULES = {
  maxChars: PROMPT_FACTS_DOM_PATH_MAX_CHARS,
  isStep: (step: string) => DOM_PATH_STEP_PATTERN.test(step),
  isPath: (path: string) => DOM_PATH_PATTERN.test(path)
}
const plain = (ident: string): string => ident

/** The CDP source, compiled as the page would run it. */
const cdpRead = new Function(`return (${PICK_ANCHOR_FACTS.source})`)() as (this: Element) => unknown

/** Pages like the comment corpus's: lists, tables, ids, classes, repeated tags, SVG, odd attributes. */
const FIXTURES: readonly string[] = [
  '<main id="app" class="shell"><ul><li>one</li><li><button id="save" class="btn primary">Save</button></li></ul></main>',
  '<header><h1>Title</h1></header><section class="card"><p>a</p><p class="dup dup x">b</p><p id="1st:odd.id">c</p></section>',
  '<table><tbody><tr><td>1</td><td><a href="#">2</a></td></tr><tr><td>3</td></tr></tbody></table>',
  '<div><span>x</span><em>y</em><span class="  spaced\tclass ">z</span></div><div><svg viewBox="0 0 10 10"><circle r="1"></circle><g><rect></rect></g></svg></div>',
  '<article id=""><figure><img alt=""><figcaption>Cap</figcaption></figure><details open><summary>S</summary><p>Body</p></details></article>'
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('htmlAnchor parity: the preload reader and the CDP read', () => {
  it.each(FIXTURES.map((html, i) => [i, html]))('fixture %i: the same steps and paths for every element', (_i, html) => {
    document.body.innerHTML = html as string
    const elements = [document.documentElement, ...Array.from(document.querySelectorAll('*')).filter(el => el !== document.documentElement)]
    expect(elements.length).toBeGreaterThan(3)
    for (const element of elements) {
      const preload = anchorStepsOf(element) ?? []
      const browser = anchorStepsFromRead(cdpRead.call(element))
      expect(browser, element.outerHTML.slice(0, 60)).toEqual(preload)
      expect(documentPathOf(browser ?? [])).toBe(documentPathOf(preload))
      expect(domPathOf(browser ?? [], plain, RULES)).toBe(domPathOf(preload, plain, RULES))
    }
  })

  it('a path below an ancestor is the tail of the same steps', () => {
    document.body.innerHTML = FIXTURES[0]
    const main = document.getElementById('app') as Element
    const save = document.getElementById('save') as Element
    const steps = anchorStepsFromRead(cdpRead.call(save)) ?? []
    const depth = (anchorStepsOf(main) ?? []).length
    expect(pathBelowOf(steps.slice(depth))).toBe(pathBelow(main, save))
  })

  it('the document path is the form main parses the file into (HtmlIndex.pathOf)', () => {
    document.body.innerHTML = FIXTURES[1]
    const target = document.getElementById('1st:odd.id') as Element
    expect(documentPathOf(anchorStepsFromRead(cdpRead.call(target)) ?? [])).toBe('html > body > section:nth-of-type(1) > p:nth-of-type(3)')
  })
})
