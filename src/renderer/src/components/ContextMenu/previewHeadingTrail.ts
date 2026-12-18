// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The section a Markdown preview block sits in, read from the rendered
 * preview (owner decision D6): the headings above the block, outermost first,
 * and the id of the nearest one – the anchor the preview gave it. A prompt
 * puts both inside its untrusted block, since heading text is document text.
 */
import { cutAtCodeUnits } from '../../../../shared/browser/textCut'

/** The class of the rendered Markdown content the headings live in. */
const CONTENT_SELECTOR = '.markdown-preview-content'

/** The longest heading text one trail step carries; longer text is cut with an ellipsis. */
export const HEADING_TEXT_MAX_CHARS = 120

/** The longest anchor (heading id) the trail carries; a longer id is cut on a whole character. */
export const HEADING_ANCHOR_MAX_CHARS = 200

/** Where a block sits. */
export interface HeadingTrail {
  /** `# Guide › ## Install › ### macOS` */
  readonly trail: string
  /** The nearest heading's id, when it has one. */
  readonly anchor?: string
}

interface Step {
  readonly level: number
  readonly text: string
  readonly id: string
}

/** A heading's text on one line, cut to {@link HEADING_TEXT_MAX_CHARS} on a whole character. */
function headingText(heading: Element): string {
  const text = (heading.textContent ?? '').replace(/\s+/g, ' ').trim()
  const chars = Array.from(text)
  return chars.length <= HEADING_TEXT_MAX_CHARS ? text : `${chars.slice(0, HEADING_TEXT_MAX_CHARS).join('')}…`
}

/**
 * The headings above `target` in its rendered content, as a trail.
 *
 * Only headings that come before the block in document order count; a
 * heading the block contains, or the block itself when it is a heading, does
 * not. A deeper heading is dropped when a heading of the same or a higher
 * level follows it, so the trail is the block's section path.
 *
 * @param target - The rendered block the menu is about.
 * @returns The trail, or `null` when no heading comes before the block.
 */
export function headingTrailOf(target: HTMLElement): HeadingTrail | null {
  const root = target.closest(CONTENT_SELECTOR) ?? target.ownerDocument.body
  const stack: Step[] = []
  for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    // Document order: stop at the first heading that is not before the block.
    if ((heading.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) break
    if (heading.contains(target)) break
    const level = Number(heading.tagName.slice(1))
    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop()
    const text = headingText(heading)
    if (text !== '') stack.push({ level, text, id: heading.id })
  }
  if (stack.length === 0) return null
  const nearest = stack[stack.length - 1]
  return {
    trail: stack.map(step => `${'#'.repeat(step.level)} ${step.text}`).join(' › '),
    ...(nearest.id === '' ? {} : { anchor: cutAtCodeUnits(nearest.id, HEADING_ANCHOR_MAX_CHARS) })
  }
}
