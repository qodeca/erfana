// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's kind word for an element (#530 "The HTML preview": the
 * label names the target "in the HTML preview's words – its kind and its
 * name", `Button “Dark mode”`).
 *
 * One table for the page's label (the sealed preload, which also passes the
 * element's `role`, input `type` and `aria-level`) and for the comment
 * window's context box (the renderer, which knows only the tag). A heading is
 * worded as the Markdown Preview words it ("H2 heading"), so the three tabs'
 * labels read alike. Anything the table does not name is a "Section", the HTML
 * Preview's `{kind}` word since spec 024 (D-04). An `<iframe>` is one too: its
 * label's suffix (` · frame other.html`, ` · inline frame`) already says it is a frame.
 *
 * Pure, as the overlay core must be (024-AC-028): the tables are `switch`
 * statements, so no page string is ever used as a key into an object, and the
 * inputs are only compared, never echoed – a page cannot put words of its own
 * into the kind.
 */

/** The word for anything the tables below do not name. */
export const HTML_DEFAULT_KIND = 'Section'

/** ARIA's default heading level when `aria-level` is missing or not 1–6. */
const DEFAULT_ARIA_HEADING_LEVEL = '2'

/** What an element says about itself beyond its tag; each value as the page wrote it, or absent. */
export interface ElementKindHints {
  /** The `role` attribute: its first token names the kind. */
  readonly role?: string | null
  /** An `<input>`'s `type` attribute. */
  readonly type?: string | null
  /** The `aria-level` attribute, for `role="heading"`. */
  readonly level?: string | null
}

function headingKind(level: string): string {
  return `H${level} heading`
}

/** `1`–`6` from a heading tag (`h2`) or an `aria-level` value, else `null`. */
function headingLevel(text: string): string | null {
  const level = /^[1-6]$/.exec(text)
  return level === null ? null : text
}

function tagKind(tag: string): string | null {
  switch (tag) {
    case 'a':
      return 'Link'
    case 'button':
      return 'Button'
    case 'p':
      return 'Paragraph'
    case 'img':
    case 'picture':
    case 'svg':
      return 'Image'
    case 'figure':
      return 'Figure'
    case 'figcaption':
    case 'caption':
      return 'Caption'
    case 'ul':
    case 'ol':
    case 'dl':
      return 'List'
    case 'li':
      return 'List item'
    case 'table':
      return 'Table'
    case 'tr':
      return 'Table row'
    case 'td':
    case 'th':
      return 'Table cell'
    case 'article':
      return 'Article'
    case 'nav':
      return 'Navigation'
    case 'header':
      return 'Header'
    case 'footer':
      return 'Footer'
    case 'aside':
      return 'Aside'
    case 'main':
      return 'Main'
    case 'form':
      return 'Form'
    case 'fieldset':
      return 'Field group'
    case 'label':
      return 'Label'
    case 'select':
      return 'Dropdown'
    case 'textarea':
      return 'Text area'
    case 'blockquote':
      return 'Block quote'
    case 'pre':
      return 'Code block'
    case 'code':
      return 'Code'
    case 'hr':
      return 'Divider'
    case 'video':
      return 'Video'
    case 'audio':
      return 'Audio'
    case 'details':
      return 'Details'
    case 'summary':
      return 'Summary'
    case 'dialog':
      return 'Dialog'
    default:
      return null
  }
}

/** An ARIA role's kind; `presentation`, `none` and roles not listed name nothing. */
function roleKind(role: string): string | null {
  switch (role) {
    case 'button':
      return 'Button'
    case 'link':
      return 'Link'
    case 'img':
    case 'image':
      return 'Image'
    case 'figure':
      return 'Figure'
    case 'paragraph':
      return 'Paragraph'
    case 'list':
      return 'List'
    case 'listitem':
      return 'List item'
    case 'table':
    case 'grid':
      return 'Table'
    case 'row':
      return 'Table row'
    case 'cell':
    case 'gridcell':
    case 'columnheader':
    case 'rowheader':
      return 'Table cell'
    case 'region':
      return 'Section'
    case 'article':
      return 'Article'
    case 'navigation':
      return 'Navigation'
    case 'banner':
      return 'Header'
    case 'contentinfo':
      return 'Footer'
    case 'complementary':
      return 'Aside'
    case 'main':
      return 'Main'
    case 'form':
    case 'search':
      return 'Form'
    case 'blockquote':
      return 'Block quote'
    case 'checkbox':
      return 'Checkbox'
    case 'switch':
      return 'Switch'
    case 'radio':
      return 'Radio button'
    case 'textbox':
    case 'searchbox':
      return 'Text field'
    case 'combobox':
    case 'listbox':
      return 'Dropdown'
    case 'slider':
      return 'Slider'
    case 'tab':
      return 'Tab'
    case 'menuitem':
      return 'Menu item'
    case 'dialog':
    case 'alertdialog':
      return 'Dialog'
    default:
      return null
  }
}

/** An `<input>`'s kind by its `type`; the default type is `text`. */
function inputKind(type: string): string {
  switch (type) {
    case 'button':
    case 'submit':
    case 'reset':
    case 'image':
      return 'Button'
    case '':
    case 'text':
    case 'email':
    case 'password':
    case 'search':
    case 'tel':
    case 'url':
    case 'number':
      return 'Text field'
    case 'checkbox':
      return 'Checkbox'
    case 'radio':
      return 'Radio button'
    case 'range':
      return 'Slider'
    default:
      return 'Field'
  }
}

/** The first token of a `role` attribute, lower case. */
function firstRole(role: string): string {
  const [first] = role.trim().toLowerCase().split(/\s+/)
  return first ?? ''
}

/**
 * The kind word of an element, capitalised: what the HTML Preview calls it.
 * A known `role` wins over the tag; `role="heading"` takes its `aria-level`.
 *
 * @param tag - The element's tag (any case).
 * @param hints - Its `role`, input `type` and `aria-level`, when the caller can read them.
 * @returns e.g. "Button", "H2 heading", "Text field"; {@link HTML_DEFAULT_KIND} for anything else.
 *
 * @example
 * ```ts
 * htmlKindWord('button') // 'Button'
 * htmlKindWord('div', { role: 'heading', level: '3' }) // 'H3 heading'
 * htmlKindWord('input', { type: 'checkbox' }) // 'Checkbox'
 * ```
 */
export function htmlKindWord(tag: string, hints: ElementKindHints = {}): string {
  const role = firstRole(hints.role ?? '')
  if (role === 'heading') return headingKind(headingLevel((hints.level ?? '').trim()) ?? DEFAULT_ARIA_HEADING_LEVEL)
  const fromRole = roleKind(role)
  if (fromRole !== null) return fromRole
  const lower = tag.toLowerCase()
  const level = lower.startsWith('h') ? headingLevel(lower.slice(1)) : null
  if (level !== null) return headingKind(level)
  if (lower === 'input') return inputKind((hints.type ?? '').trim().toLowerCase())
  return tagKind(lower) ?? HTML_DEFAULT_KIND
}
