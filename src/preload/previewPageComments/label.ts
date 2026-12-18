// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The overlay's element label (docs/designs/comments/html-preview-comments.md §10.2,
 * §10.10; test J-001; owner decision 2026-11-01, differences table D-03, D-05;
 * #530 "The HTML preview"): the element's kind and its name in plain words,
 * `Button “Buy now”`, within 40 characters, plus a suffix – ` · script` for a
 * JS-built element, ` · frame other.html` for a same-project frame,
 * ` · 2 comments`, ` · refused frame` or ` · inline frame` for a frame that is
 * not commentable inside. The code (`button#buy.cta.primary`: at most two
 * classes then `…`) and the size stay apart: the view shows them only while
 * Alt is held, the one hover a label the pointer cannot reach can offer.
 *
 * The page gives no line number here (D-34), so the name – the element's
 * accessible name or its opening words (`elementName.ts`) – tells nested parts
 * apart. It, like the ids and classes, is page text: only ever set as
 * `textContent`, never parsed as markup. Only the kind and name
 * ({@link kindAndName}) goes to main, on a `menu` pick, for the Select menu's
 * accessible name and the prompt dialog's context box (#530); main's schema
 * bounds it and refuses control and format characters.
 */
import { LABEL_MAX_CHARS, LABEL_MAX_CLASSES } from './constants'
import { cut, elementKind, elementName } from './elementName'
import type { Box } from './geometry'

/** The styled runs of a label: the kind word (accent), the rest (paper), the code and the size (muted). */
export interface LabelParts {
  readonly tag: string
  readonly rest: string
  readonly code: string
  readonly size: string
}

/** What a label says beyond the element's own name. */
export type LabelSuffix =
  | { readonly kind: 'none' }
  | { readonly kind: 'script' }
  | { readonly kind: 'frame'; readonly file: string }
  | { readonly kind: 'refused-frame' }
  | { readonly kind: 'inline-frame' }

const ELLIPSIS = '…'
/** The space and quote marks around the name: ` “` and `”`. */
const NAME_FRAME_CHARS = 3

/** `#id.cls1.cls2…` – the id and at most two classes. */
function nameOf(element: Element): string {
  const id = element.id === '' ? '' : `#${element.id}`
  const classes = [...element.classList]
  const shown = classes.slice(0, LABEL_MAX_CLASSES).map(name => `.${name}`).join('')
  return `${id}${shown}${classes.length > LABEL_MAX_CLASSES ? ELLIPSIS : ''}`
}

function suffixText(suffix: LabelSuffix): string {
  switch (suffix.kind) {
    case 'script':
      return ' · script'
    case 'frame':
      return ` · frame ${suffix.file}`
    case 'refused-frame':
      return ' · refused frame'
    case 'inline-frame':
      return ' · inline frame'
    default:
      return ''
  }
}

function commentsText(count: number): string {
  if (count <= 0) return ''
  return count === 1 ? ' · 1 comment' : ` · ${count} comments`
}

/**
 * The label of `element`, sized from `box` (its border box).
 *
 * @param comments - Open comments on the element's pin, if it has one.
 */
export function labelOf(
  element: Element,
  box: Box,
  suffix: LabelSuffix,
  comments: number
): LabelParts {
  // The suffix says what the element is; its name gives way to it.
  const kind = elementKind(element)
  const after = `${suffixText(suffix)}${commentsText(comments)}`
  const room = LABEL_MAX_CHARS - [...kind].length - [...after].length
  const name = room > NAME_FRAME_CHARS ? elementName(element, room - NAME_FRAME_CHARS) : ''
  const rest = cut(`${name === '' ? '' : ` “${name}”`}${after}`, LABEL_MAX_CHARS - [...kind].length)
  return {
    tag: kind,
    rest,
    code: cut(`${element.localName}${nameOf(element)}`, LABEL_MAX_CHARS),
    size: `${Math.round(box.width)}×${Math.round(box.height)}`
  }
}

/**
 * The element's kind and name without a suffix – `Button “Dark mode”`, or the
 * kind alone when it has no name – within the label's
 * {@link LABEL_MAX_CHARS}: what a `menu` pick tells main (#530, spec frame
 * #dialog-change). Cleaned as the label is (`elementName.ts`), so it carries
 * no control, format or lone surrogate character.
 */
export function kindAndName(element: Element): string {
  const kind = elementKind(element)
  const room = LABEL_MAX_CHARS - [...kind].length
  const name = room > NAME_FRAME_CHARS ? elementName(element, room - NAME_FRAME_CHARS) : ''
  return name === '' ? kind : `${kind} “${name}”`
}

/** The label as one line of text (a pin's label). Never sent to main: the live region words main's facts (S-L-A). */
export function labelText(parts: LabelParts): string {
  return `${parts.tag}${parts.rest}`
}

/** The file name a frame's `src` names (`docs/other.html` → `other.html`). */
export function frameFileOf(src: string): string {
  try {
    const { pathname } = new URL(src)
    const name = pathname.slice(pathname.lastIndexOf('/') + 1)
    return cut(decodeURIComponent(name), LABEL_MAX_CHARS)
  } catch {
    return ''
  }
}
