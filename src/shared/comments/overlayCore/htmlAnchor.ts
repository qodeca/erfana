// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where an HTML element sits, worked out from plain facts (#530 slice 13,
 * plan T18, QG A7): one algorithm for the two readers that see a page.
 *
 * - The HTML Preview's sealed preload reads the facts from a live `Element`
 *   (`src/preload/previewPageComments/domPath.ts`) – it may import only this
 *   folder (`erfana:preload-self-contained`, ADR 0006).
 * - The built-in browser reads the same facts with a frozen CDP function
 *   (`PICK_ANCHOR_FACTS` in `browser/cdp/cdpPickFunctions.ts`), run under V8's
 *   side-effect check, so no module code runs in that page; main then calls
 *   this module.
 *
 * A fact is one {@link AnchorStep} per element – its tag, its place among
 * its parent's element children of that tag, its `id` and its classes – and a
 * chain lists them outermost first. Every answer is built from those alone,
 * so the two readers agree whenever they read the same facts
 * (`htmlAnchor.parity.test.ts`).
 *
 * Pure, as the overlay core must be (024-AC-028): no import, no host global,
 * no module state. The patterns and caps a caller checks a DOM path against
 * come in as arguments ({@link DomPathRules}), so nothing here is a second
 * copy of them.
 */

/** One element of a chain, as both readers see it. */
export interface AnchorStep {
  /** The element's `localName`. */
  readonly tag: string
  /** 1-based place among its parent's element children with the same tag (`:nth-of-type`). */
  readonly nth: number
  /** The `id` attribute, `''` when there is none. */
  readonly id: string
  /** The `class` attribute's tokens, in order. */
  readonly classes: readonly string[]
}

/** `CSS.escape`, or the same rules written out. */
export type CssEscape = (ident: string) => string

/**
 * What a DOM path must pass to be one main accepts: its cap, and its step and
 * path patterns (`DOM_PATH_STEP_PATTERN`, `DOM_PATH_PATTERN`) as tests – the
 * core names no host type, a `RegExp` included.
 */
export interface DomPathRules {
  readonly maxChars: number
  readonly isStep: (step: string) => boolean
  readonly isPath: (path: string) => boolean
}

/** Joins the steps of every path here; a tag name never holds a space. */
const STEP_SEPARATOR = ' > '

/** A step with only the tag and its place: `li:nth-of-type(3)`. */
export function bareStep(step: AnchorStep): string {
  return `${step.tag}:nth-of-type(${step.nth})`
}

/**
 * The path of the last step below the element just above the first one, in
 * the form main's runtime paths take (`ul:nth-of-type(1) > li:nth-of-type(3)`);
 * `''` for no steps – the ancestor itself.
 *
 * @param below - The steps below the ancestor, outermost first, the element last.
 */
export function pathBelowOf(below: readonly AnchorStep[]): string {
  return below.map(bareStep).join(STEP_SEPARATOR)
}

/** Whether `tag` is one the HTML parser makes once per document, so a path names it bare. */
function isSingleton(tag: string): boolean {
  return tag === 'html' || tag === 'head' || tag === 'body'
}

/**
 * The element's absolute structural path, from `html` down, in the form main's
 * parse of the file writes and looks up (`HtmlIndex.pathOf`,
 * `HtmlIndex.elementAtPath`): `html`, `head` and `body` bare, every other step
 * with its place – `html > body > main:nth-of-type(1) > button:nth-of-type(2)`.
 * `''` for no steps.
 *
 * @param chain - The document element first, the element last.
 */
export function documentPathOf(chain: readonly AnchorStep[]): string {
  return chain.map(step => (isSingleton(step.tag) ? step.tag : bareStep(step))).join(STEP_SEPARATOR)
}

/** A step with the escaped id and classes, or the bare step when that would not pass `rules`. */
function fullStep(step: AnchorStep, escape: CssEscape | null, rules: DomPathRules): string {
  if (escape === null) return bareStep(step)
  const id = step.id === '' ? '' : `#${escape(step.id)}`
  const classes = step.classes.map(name => `.${escape(name)}`).join('')
  const full = `${step.tag}${id}${classes}:nth-of-type(${step.nth})`
  return rules.isStep(full) ? full : bareStep(step)
}

/**
 * Fit the steps in `rules.maxChars`: first the ancestors lose their ids and
 * classes, outermost first; then the outermost steps go; last, the element
 * itself loses its id and classes.
 */
function fitSteps(chain: readonly AnchorStep[], escape: CssEscape | null, rules: DomPathRules): string[] {
  const forms = chain.map(step => ({ full: fullStep(step, escape, rules), bare: bareStep(step) }))
  const fits = (steps: readonly string[]): boolean => steps.join(STEP_SEPARATOR).length <= rules.maxChars
  const withBare = (count: number): string[] => forms.map((form, at) => (at < count ? form.bare : form.full))
  let steps = withBare(0)
  for (let count = 1; count < forms.length && !fits(steps); count++) steps = withBare(count)
  while (steps.length > 1 && !fits(steps)) steps.shift()
  return fits(steps) ? steps : forms.slice(-1).map(form => form.bare)
}

/**
 * The prompts' DOM path of the last step (#509 M22): `tag#id.class:nth-of-type(n)`
 * steps from the document element down, fitted to `rules.maxChars`; or
 * `null` when no path `rules` accept can name it (a tag outside the pattern,
 * a namespaced one, an empty chain).
 *
 * @param chain - The document element first, the element last.
 * @param escape - `CSS.escape`; with `null` the steps carry no id or classes.
 * @param rules - The pattern and cap main checks the path against.
 */
export function domPathOf(chain: readonly AnchorStep[], escape: CssEscape | null, rules: DomPathRules): string | null {
  if (chain.length === 0) return null
  const path = fitSteps(chain, escape, rules).join(STEP_SEPARATOR)
  return path.length <= rules.maxChars && rules.isPath(path) ? path : null
}

/**
 * The `class` attribute's tokens as the DOM's `classList` holds them: split on
 * ASCII white space, in order, each once, none empty.
 *
 * @param value - The attribute's value, `''` when there is none.
 */
export function classTokensOf(value: string): string[] {
  const tokens: string[] = []
  for (const token of value.split(/[\t\n\f\r ]+/)) {
    if (token !== '' && !tokens.includes(token)) tokens.push(token)
  }
  return tokens
}
