// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode's words, one module for the three tabs that have it – the
 * built-in browser, the Markdown preview and the HTML preview (#507, #508,
 * #509; plan D20, D24, D26). Main and the renderer both read it, so the words
 * a screen reader hears and the words drawn on screen cannot drift apart.
 *
 * Pure and platform-free: callers pass the shortcut labels they print
 * (`formatShortcut` in the renderer), so nothing here reads the platform.
 */

/** The mode's name: the toggle's accessible name and the start of its label. */
export const SELECT_MODE_NAME = 'Select mode'

/** Said once, politely, when the mode turns on (the same in all three tabs). */
export const ANNOUNCE_ON = 'Select mode on. Click an element to select it, then its … button or Enter for actions. Esc to leave.'

/** Said once, politely, when the mode turns off. */
export const ANNOUNCE_OFF = 'Select mode off.'

/** The separator between a label's clauses. */
export const SELECT_LABEL_SEPARATOR = ' · '

/**
 * Where the tab is while the mode is on (D20, #530 "The violet label"): the
 * page or content, the Select menu, a dialog, focus in another panel (`out`),
 * or a note that takes the target's place for 4 s. The browser's toolbar is
 * no place of its own: focus there reads as `out` (#530 QG M6).
 */
export type SelectModePlace = 'page' | 'menu' | 'dialog' | 'out' | 'note'

/** Which tab's words `out` takes: the browser's page, or a preview. */
export type SelectSurface = 'browser' | 'preview'

/** Why the toggle cannot be used now; each kind has one sentence. */
export type SelectModeDisabledKind = 'emptyTab' | 'notLoaded'

/**
 * The outlined target in parts, so the label can drop them whole when it does
 * not fit (#530): the browser's `article` with its classes, id and size; a
 * preview's words ("H2 heading, line 5", "Button “Dark mode”") as `name` only.
 */
export interface SelectTargetParts {
  /** The tag, or a preview's whole target words. Never dropped. */
  readonly name: string
  readonly id?: string
  readonly classes?: readonly string[]
  /** e.g. "344 × 193". Never dropped. */
  readonly size?: string
}

/** A note or an error that takes the target's place for 4 s, with its short form. */
export interface SelectNote {
  readonly text: string
  readonly short: string
}

/** What one label is about. */
export interface SelectLabelInput {
  readonly place: SelectModePlace
  /** The outlined target, already worded or in parts; used on the page only. */
  readonly target?: SelectTargetParts | string | null
  /** `out` names the browser's page or the preview; the browser by default. */
  readonly surface?: SelectSurface
  /** The note, for the `note` place. */
  readonly note?: SelectNote
}

/** Options of {@link selectModeLabel}. */
export interface SelectLabelOptions {
  readonly surface?: SelectSurface
  readonly note?: SelectNote
}

const MENU_TEXT = 'Esc closes the menu'
const LEAVE_HINT = 'Esc to leave'
/** "Select mode" at its shortest – the last thing to give way. */
const SHORT_NAME = 'Select'

/** The most shortenings one label has (the IPC bound the HTML preview reads, #530 QG F14). */
export const SELECT_LABEL_MAX_SHORTENINGS = 6

const DISABLED_TEXT: Readonly<Record<SelectModeDisabledKind, string>> = {
  emptyTab: 'Load a page to use Select mode',
  notLoaded: 'Select mode – available once the page has loaded'
}

/** Control and format characters, line and paragraph separators: never drawn or spoken in a label. */
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/**
 * `text` without {@link UNPRINTABLE} characters (#530 QG-7 S5): a page writes
 * its ids and class names, and a bidi override, a zero-width character or an
 * escape sequence in one must not reach the label.
 */
function printable(text: string): string {
  return text.replace(UNPRINTABLE, '')
}

/** The target's words with its id and classes when `keep` says so: "article#main.card 344 × 193". */
function targetWords(parts: SelectTargetParts, keep: { readonly id: boolean; readonly classes: boolean }): string {
  const idText = printable(parts.id ?? '')
  const id = keep.id && idText !== '' ? `#${idText}` : ''
  const classes = keep.classes ? (parts.classes ?? []).map(printable).filter(name => name !== '').map(name => `.${name}`).join('') : ''
  const size = parts.size !== undefined && parts.size !== '' ? ` ${parts.size}` : ''
  return `${parts.name.trim()}${id}${classes}${size}`.trim()
}

/** The target's forms, longest first: whole, without its classes, then without its id too. */
function targetForms(target: SelectTargetParts | string | null | undefined): string[] {
  if (target === null || target === undefined) return ['']
  if (typeof target === 'string') return [target.trim()]
  return [
    targetWords(target, { id: true, classes: true }),
    targetWords(target, { id: true, classes: false }),
    targetWords(target, { id: false, classes: false })
  ]
}

/** One label's clauses joined, the middle one left out when blank. */
function clauses(name: string, middle: string, end: string): string {
  return [name, middle, end].filter(part => part !== '').join(SELECT_LABEL_SEPARATOR)
}

/** The list without repeats, in order. */
function distinct(forms: readonly string[]): string[] {
  return forms.filter((form, at) => forms.indexOf(form) === at)
}

/**
 * Every form of the label, longest first, in the order its parts give way
 * when it does not fit (#530 "The violet label"): the target's class names,
 * then its id (tag and size stay) → a note's short form → "Select mode"
 * becomes "Select". "Esc to leave" never drops and nothing is cut mid-word.
 * A dialog has no label: the list is empty.
 *
 * The renderer fits the list with {@link fitSelectLabel}; the HTML preview's
 * page gets the list and measures it with its own fonts (QG F14).
 *
 * @param input - {@link SelectLabelInput}
 * @returns At most {@link SELECT_LABEL_MAX_SHORTENINGS} forms; empty for a dialog.
 *
 * @example
 * ```ts
 * selectLabelShortenings({ place: 'page', target: { name: 'article', classes: ['card'], size: '344 × 193' } })
 * // ['Select mode · article.card 344 × 193 · Esc to leave', 'Select mode · article 344 × 193 · Esc to leave',
 * //  'Select · article 344 × 193 · Esc to leave']
 * ```
 */
export function selectLabelShortenings(input: SelectLabelInput): string[] {
  switch (input.place) {
    case 'dialog':
      return []
    case 'menu':
      return [MENU_TEXT]
    case 'out': {
      const continueText = `click the ${input.surface === 'preview' ? 'preview' : 'page'} to continue`
      return [clauses(SELECT_MODE_NAME, continueText, ''), clauses(SHORT_NAME, continueText, '')]
    }
    case 'note': {
      const note = input.note ?? { text: '', short: '' }
      const forms = [clauses(SELECT_MODE_NAME, note.text, LEAVE_HINT), clauses(SELECT_MODE_NAME, note.short, LEAVE_HINT), clauses(SHORT_NAME, note.short, LEAVE_HINT)]
      return distinct(forms).slice(0, SELECT_LABEL_MAX_SHORTENINGS)
    }
    default: {
      const forms = targetForms(input.target)
      const shortest = forms.at(-1) ?? ''
      return distinct([...forms.map(form => clauses(SELECT_MODE_NAME, form, LEAVE_HINT)), clauses(SHORT_NAME, shortest, LEAVE_HINT)]).slice(
        0,
        SELECT_LABEL_MAX_SHORTENINGS
      )
    }
  }
}

/**
 * The first form that fits (#530 "measured, not a fixed width"), else the
 * shortest; `null` when there is no label (a dialog).
 *
 * @param shortenings - {@link selectLabelShortenings}' list, longest first.
 * @param measure - A form's width, in the units of `maxWidth` (a canvas `measureText` in the UI font).
 * @param maxWidth - The room the label has.
 */
export function fitSelectLabel(shortenings: readonly string[], measure: (text: string) => number, maxWidth: number): string | null {
  if (shortenings.length === 0) return null
  return shortenings.find(form => measure(form) <= maxWidth) ?? shortenings[shortenings.length - 1]
}

/**
 * The mode label for where the tab is, at its full length – the one place that
 * turns a place into words (D20, QG-4b M1); `null` while a dialog is open,
 * which has no label (#530: it would sit unreadable under the scrim).
 *
 * @param place - Where the tab is.
 * @param target - The outlined target, worded or in parts; used on the page only, ignored when blank.
 * @param options - `surface` for `out`, `note` for `note`.
 * @returns The label text, or `null`.
 *
 * @example
 * ```ts
 * selectModeLabel('page') // 'Select mode · Esc to leave'
 * selectModeLabel('page', 'List item, line 14') // 'Select mode · List item, line 14 · Esc to leave'
 * selectModeLabel('menu') // 'Esc closes the menu'
 * selectModeLabel('out', null, { surface: 'preview' }) // 'Select mode · click the preview to continue'
 * selectModeLabel('dialog') // null
 * ```
 */
export function selectModeLabel(place: SelectModePlace, target?: SelectTargetParts | string | null, options: SelectLabelOptions = {}): string | null {
  return selectLabelShortenings({ place, target, ...options })[0] ?? null
}

/**
 * The toggle's tooltip: the name and its shortcut, plus the previews' older
 * chord while it is kept (Cmd/Ctrl+Alt+M, one more release – D16).
 *
 * @param shortcut - The printed Cmd/Ctrl+E label, e.g. `⌘E` or `Ctrl+E`.
 * @param alt - The printed second chord, e.g. `⌥⌘M`; omitted in the browser.
 * @returns e.g. "Select mode (⌘E)" or "Select mode (⌘E or ⌥⌘M)".
 */
export function toggleTooltip(shortcut: string, alt?: string): string {
  const chords = alt === undefined || alt === '' ? shortcut : `${shortcut} or ${alt}`
  return `${SELECT_MODE_NAME} (${chords})`
}

/**
 * What Up and Down say where there is no parent or no child (plan D30; owner
 * decision 2026-12-17: Down is always the first child), and Left and Right at
 * the ends of a level: spoken because the outline alone is invisible to a
 * screen reader. `backAtStart` is no longer said – Down keeps no way back.
 */
export const KEY_MOVE_END_TEXT = Object.freeze({
  topOfPage: 'Top of the page',
  backAtStart: 'Back at the element you started from',
  noChild: 'Nothing inside to select',
  /** Left at the first element of its level, Right at the last (#530 "Keys"): the browser's words. */
  firstSibling: 'First element at this level',
  lastSibling: 'Last element at this level'
} as const)

/**
 * What the tab's polite region says after a successful send (D24): nothing
 * visible appears, so this is the only confirmation.
 *
 * @param action - The action's name, e.g. "Ask".
 * @param terminal - The target terminal's name.
 * @returns e.g. "Sent Ask to Terminal 1".
 */
export function sentAnnouncement(action: string, terminal: string): string {
  return `Sent ${action} to ${terminal}`
}

/**
 * Why the toggle is `aria-disabled` (#507 "Toggle"): an empty browser tab
 * or an Erfana page, or a preview whose page has not loaded yet. A preview
 * where comments cannot be used keeps its own unavailable sentence.
 *
 * @param kind - Why the mode cannot be used.
 * @returns The sentence the toggle shows.
 */
export function disabledReason(kind: SelectModeDisabledKind): string {
  return DISABLED_TEXT[kind]
}

/**
 * Where focus can be in a browser tab: the same places as every tab – the
 * browser's prompt dialog is the modal dialog too (#530), and its toolbar
 * reads as `out` (QG M6).
 */
export type BrowserSelectPlace = SelectModePlace

/**
 * The browser's mode label for where focus is: {@link selectModeLabel} in the
 * browser's words; `null` while a dialog is open.
 *
 * @param place - Where focus is in the browser tab.
 * @returns The label text, or `null`.
 *
 * @example
 * ```ts
 * browserSelectLabel('page') // 'Select mode · Esc to leave'
 * ```
 */
export function browserSelectLabel(place: BrowserSelectPlace): string | null {
  return selectModeLabel(place, null, { surface: 'browser' })
}
