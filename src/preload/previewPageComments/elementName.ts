// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What the HTML Preview calls an element – its kind and its name (#530 "The
 * HTML preview", "The violet label": `Button “Dark mode”`).
 *
 * The kind comes from the shared table (`overlayCore/elementKind.ts`), which
 * only looks the tag, `role`, input `type` and `aria-level` up. The name is
 * the element's accessible name as far as a cheap read gets it: `aria-label`,
 * then the elements `aria-labelledby` names, then an image's `alt`, a button
 * input's `value`, a form field's `<label>` or `placeholder`, then the words
 * in the element, then its `title`.
 *
 * All of it is page text: bounded before it is cleaned, stripped of control,
 * format and lone surrogate characters (so a bidi control cannot reorder the
 * label), whitespace collapsed, cut to the room given; only ever set as
 * `textContent`, never parsed as markup. A `menu` pick sends main the kind
 * and name (`label.ts` `kindAndName`) and nothing else of it (#530).
 */
import { htmlKindWord } from '../../shared/comments/overlayCore/elementKind'

const ELLIPSIS = '…'
/** Text a reader never sees as words. */
const UNREAD_PARENTS: ReadonlySet<string | undefined> = new Set(['script', 'style', 'noscript', 'template'])
/** Characters a label never shows: controls, format characters (bidi), lone surrogates from a bounded read. */
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Cs}]/gu
/** How many times the room an attribute is read up to before it is cleaned: collapsing spaces shortens it. */
const ATTRIBUTE_READ_FACTOR = 4
/** The most `aria-labelledby` ids followed. */
const LABELLED_BY_MAX_IDS = 3
/** Form fields whose name may come from a `<label>` or a `placeholder`. */
const FIELD_TAGS: ReadonlySet<string> = new Set(['input', 'select', 'textarea'])
/** Elements whose `alt` is their name. */
const ALT_TAGS: ReadonlySet<string> = new Set(['img', 'area'])
const BUTTON_INPUT_TYPES: ReadonlySet<string> = new Set(['button', 'submit', 'reset'])

/** `text` cut to `max` characters, ending in `…` when it was longer. */
export function cut(text: string, max: number): string {
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}${ELLIPSIS}`
}

/** `text` with hidden characters gone and whitespace collapsed, not trimmed. */
function clean(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, ' ').replace(/\s+/g, ' ')
}

/** Words cut to `room`, with no space left before the `…`. */
function fitted(words: string, room: number): string {
  return cut(words.trim(), room).replace(/ …$/, ELLIPSIS)
}

/** An attribute's words within `room`, or `''`; an attribute of any length is read only up to a bound. */
function attributeWords(element: Element, name: string, room: number): string {
  const value = element.getAttribute(name)
  if (value === null) return ''
  return fitted(clean(value.slice(0, room * ATTRIBUTE_READ_FACTOR)), room)
}

/**
 * The first `room` characters of the words in `element`, and no more of the
 * page than that: this runs as the pointer moves, over elements of any size.
 */
export function openingWords(element: Element, room: number): string {
  const walker = element.ownerDocument.createTreeWalker(element, 4 /* NodeFilter.SHOW_TEXT */)
  let words = ''
  while ([...words].length <= room) {
    // SHOW_TEXT yields only text nodes, each below `element`, so each has a parent.
    const node = walker.nextNode() as Text | null
    if (node === null) break
    if (UNREAD_PARENTS.has(node.parentElement?.localName)) continue
    words = clean(`${words} ${node.data}`).trimStart()
  }
  return fitted(words, room)
}

/** The words of the elements `aria-labelledby` names, in order. */
function labelledByWords(element: Element, room: number): string {
  const ids = (element.getAttribute('aria-labelledby') ?? '').slice(0, room * ATTRIBUTE_READ_FACTOR).trim()
  if (ids === '') return ''
  const words = ids
    .split(/\s+/)
    .slice(0, LABELLED_BY_MAX_IDS)
    .map(id => element.ownerDocument.getElementById(id))
    .filter((named): named is HTMLElement => named !== null && named !== element)
    .map(named => openingWords(named, room))
  return fitted(words.join(' '), room)
}

/** A form field's own name: its first `<label>`, else its `placeholder`. */
function fieldWords(element: Element, room: number): string {
  const label = (element as HTMLInputElement).labels?.[0]
  const fromLabel = label === undefined ? '' : openingWords(label, room)
  return fromLabel !== '' ? fromLabel : attributeWords(element, 'placeholder', room)
}

/** The name the element's own markup gives it, before its words: `''` when it gives none. */
function markupName(element: Element, room: number): string {
  const tag = element.localName
  const type = (element.getAttribute('type') ?? '').toLowerCase()
  if (ALT_TAGS.has(tag) || (tag === 'input' && type === 'image')) return attributeWords(element, 'alt', room)
  if (tag === 'input' && BUTTON_INPUT_TYPES.has(type)) return attributeWords(element, 'value', room)
  return FIELD_TAGS.has(tag) ? fieldWords(element, room) : ''
}

/**
 * The kind word of `element`, as the label starts it: "Button", "H2 heading".
 *
 * @param element - The page element.
 * @returns The capitalised kind; "Section" for anything the table does not name.
 */
export function elementKind(element: Element): string {
  return htmlKindWord(element.localName, {
    role: element.getAttribute('role'),
    type: element.getAttribute('type'),
    level: element.getAttribute('aria-level')
  })
}

/**
 * The name of `element` within `room` characters, or `''` when it has none
 * (a decorative `<img alt="">`, an empty `<div>`).
 *
 * @param element - The page element.
 * @param room - The most characters the name may take; it ends in `…` when cut.
 * @returns The cleaned name.
 */
export function elementName(element: Element, room: number): string {
  if (room <= 0) return ''
  const readers: ReadonlyArray<() => string> = [
    () => attributeWords(element, 'aria-label', room),
    () => labelledByWords(element, room),
    () => markupName(element, room),
    () => openingWords(element, room),
    () => attributeWords(element, 'title', room)
  ]
  for (const read of readers) {
    const name = read()
    if (name !== '') return name
  }
  return ''
}
