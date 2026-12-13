// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The HTML preview's prompt facts (#509, plan D18, QG-4b M4, M22): what a
 * Select-mode menu pick tells the prompts about its element – a DOM path and
 * an outer-HTML excerpt. Both are page text: they travel page → main →
 * renderer untouched, are never logged, never worded into a menu header or an
 * announcement, and reach a prompt only inside its untrusted block.
 *
 * The caps and the DOM-path shape live here, with no zod, so the preload that
 * builds the facts and the schemas that check them read the same rule.
 */

/** Characters (UTF-16 units) in a DOM path. */
export const PROMPT_FACTS_DOM_PATH_MAX_CHARS = 512

/** UTF-16 units of outer HTML a pick carries; longer HTML is cut and flagged. */
export const PROMPT_FACTS_OUTER_HTML_MAX_CHARS = 4_000

/**
 * One identifier as `CSS.escape` writes it: ASCII name characters, a
 * backslash before an ASCII punctuation mark, a hex escape ending in one
 * space, or a non-ASCII character that is not a control, format, separator or
 * unassigned one (so no bidi override or line separator gets through).
 */
const IDENT = String.raw`(?:[A-Za-z0-9_-]|\\[!-\/:-@\[-\x60{-~]|\\[0-9a-fA-F]{1,6} |[^\x00-\x7F\p{C}\p{Z}])+`

/** One step: a tag, an optional id, classes, then its place among same-tag siblings. */
const STEP = String.raw`[A-Za-z][A-Za-z0-9-]*(?:#${IDENT})?(?:\.${IDENT})*:nth-of-type\([1-9]\d{0,5}\)`

/** A whole step, for a builder that checks one at a time. */
export const DOM_PATH_STEP_PATTERN = new RegExp(`^${STEP}$`, 'u')

/**
 * A DOM path: steps joined by ` > `, e.g.
 * `html:nth-of-type(1) > body:nth-of-type(1) > p#intro.lead:nth-of-type(2)`.
 */
export const DOM_PATH_PATTERN = new RegExp(`^${STEP}(?: > ${STEP})*$`, 'u')
