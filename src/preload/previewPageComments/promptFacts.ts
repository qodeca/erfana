// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Prompt facts of a menu pick (#509, plan D18, QG-4b M4, M22): the element's
 * DOM path and an excerpt of its outer HTML, for the HTML preview's prompts.
 *
 * Page text, never trusted: main checks both against the strict pick schema
 * (the DOM path against `DOM_PATH_PATTERN`), passes them through unchanged,
 * never logs them and never words them into a header or an announcement; a
 * prompt renders them only inside its fenced untrusted block. Sent on menu
 * picks only.
 */
import {
  DOM_PATH_PATTERN,
  DOM_PATH_STEP_PATTERN,
  PROMPT_FACTS_DOM_PATH_MAX_CHARS,
  PROMPT_FACTS_OUTER_HTML_MAX_CHARS
} from './constants'
import { nthOfType } from './domPath'

/** What a menu pick says for the prompts. */
export interface PromptFacts {
  /** `tag#id.class:nth-of-type(n)` steps from the document element down, joined by ` > `. */
  readonly domPath: string
  /** The element's outer HTML, cut to {@link PROMPT_FACTS_OUTER_HTML_MAX_CHARS}. */
  readonly outerHtml: string
  /** The outer HTML was longer and has been cut. */
  readonly cut?: true
}

/** `CSS.escape`. */
export type CssEscape = (ident: string) => string

const STEP_SEPARATOR = ' > '

/** At most `max` UTF-16 units of `text` from the start, never splitting a surrogate pair. */
function cutAt(text: string, max: number): string {
  if (text.length <= max) return text
  const unit = text.charCodeAt(max - 1)
  return text.slice(0, unit >= 0xd800 && unit <= 0xdbff ? max - 1 : max)
}

/** The frame's own `CSS.escape`, or `null` where the frame has none. */
function frameEscape(element: Element): CssEscape | null {
  const css = element.ownerDocument.defaultView?.CSS
  return typeof css?.escape === 'function' ? (ident: string) => css.escape(ident) : null
}

/** A step with only the tag and its place: the fallback when an id or a class would not pass the pattern. */
function bareStep(element: Element): string {
  return `${element.localName}:nth-of-type(${nthOfType(element)})`
}

/** A step with the `CSS.escape`d id and classes, or the bare step when that would not pass the pattern. */
function fullStep(element: Element, escape: CssEscape | null): string {
  if (escape === null) return bareStep(element)
  const id = element.id === '' ? '' : `#${escape(element.id)}`
  const classes = Array.from(element.classList, name => `.${escape(name)}`).join('')
  const step = `${element.localName}${id}${classes}:nth-of-type(${nthOfType(element)})`
  return DOM_PATH_STEP_PATTERN.test(step) ? step : bareStep(element)
}

/** The element and its ancestors up to the document element, outermost first. */
function chainOf(element: Element): Element[] {
  const chain: Element[] = []
  for (let cur: Element | null = element; cur !== null; cur = cur.parentElement) chain.unshift(cur)
  return chain
}

/**
 * Fit the steps in {@link PROMPT_FACTS_DOM_PATH_MAX_CHARS}: first the
 * ancestors lose their ids and classes, outermost first; then the outermost
 * steps go; last, the element itself loses its id and classes.
 */
function fitSteps(chain: readonly Element[], escape: CssEscape | null): string[] {
  const steps = chain.map(element => fullStep(element, escape))
  const fits = (): boolean => steps.join(STEP_SEPARATOR).length <= PROMPT_FACTS_DOM_PATH_MAX_CHARS
  for (let i = 0; i < steps.length - 1 && !fits(); i++) steps[i] = bareStep(chain[i])
  while (steps.length > 1 && !fits()) steps.shift()
  if (!fits()) steps[0] = bareStep(chain[chain.length - 1])
  return steps
}

/**
 * The DOM path of `element` (M22), or `undefined` when no path that main
 * accepts can name it (a tag outside `[A-Za-z][A-Za-z0-9-]*`, e.g. a
 * namespaced one).
 *
 * @param element - The picked element.
 * @param escape - `CSS.escape`; the frame's own by default. With `null` (a
 *   frame that has none) the steps carry no id or classes.
 */
export function domPathOf(element: Element, escape: CssEscape | null = frameEscape(element)): string | undefined {
  const path = fitSteps(chainOf(element), escape).join(STEP_SEPARATOR)
  return path.length <= PROMPT_FACTS_DOM_PATH_MAX_CHARS && DOM_PATH_PATTERN.test(path) ? path : undefined
}

/**
 * The prompt facts of `element` (M4), or `undefined` when its DOM path
 * cannot be named – the pick then goes without them and the prompts say why.
 *
 * @param element - The picked element.
 * @param escape - `CSS.escape`; the frame's own by default.
 */
export function promptFactsOf(element: Element, escape: CssEscape | null = frameEscape(element)): PromptFacts | undefined {
  const domPath = domPathOf(element, escape)
  if (domPath === undefined) return undefined
  const html = element.outerHTML
  const outerHtml = cutAt(html, PROMPT_FACTS_OUTER_HTML_MAX_CHARS)
  return outerHtml.length < html.length ? { domPath, outerHtml, cut: true } : { domPath, outerHtml }
}
