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
export const ANNOUNCE_ON = 'Select mode on. Click or right-click an element, or press Enter, for actions. Esc to leave.'

/** Said once, politely, when the mode turns off. */
export const ANNOUNCE_OFF = 'Select mode off.'

/** The separator between a label's clauses. */
export const SELECT_LABEL_SEPARATOR = ' · '

/**
 * Where focus is while the mode is on (D20): the page or content, the Select
 * menu, the prompt dialog, the tab's toolbar, or (browser only) outside the
 * tab, where keys go elsewhere.
 */
export type SelectModePlace = 'page' | 'menu' | 'dialog' | 'toolbar' | 'out'

/** Why the toggle cannot be used now; each kind has one sentence. */
export type SelectModeDisabledKind = 'emptyTab' | 'notLoaded'

const PLACE_TEXT: Readonly<Record<Exclude<SelectModePlace, 'page'>, string>> = {
  menu: 'Esc closes the menu',
  dialog: 'Esc or Cancel closes the dialog',
  toolbar: 'Esc returns to the page',
  // No key is named while keys go elsewhere.
  out: `${SELECT_MODE_NAME}${SELECT_LABEL_SEPARATOR}click the page to continue`
}

const LEAVE_HINT = 'Esc to leave'

const DISABLED_TEXT: Readonly<Record<SelectModeDisabledKind, string>> = {
  emptyTab: 'Load a page to use Select mode',
  notLoaded: 'Select mode – available once the page has loaded'
}

/**
 * The mode label for where focus is – the one place that turns a place into
 * words (D20, QG-4b M1). The browser's status bar and the previews' label over
 * the content both call it.
 *
 * @param place - Where focus is.
 * @param target - The previews' target, already worded (e.g. "List item, line 14");
 *   used only on the page, and ignored when blank.
 * @returns The label text.
 *
 * @example
 * ```ts
 * selectModeLabel('page') // 'Select mode · Esc to leave'
 * selectModeLabel('page', 'List item, line 14') // 'Select mode · List item, line 14 · Esc to leave'
 * selectModeLabel('menu') // 'Esc closes the menu'
 * ```
 */
export function selectModeLabel(place: SelectModePlace, target?: string): string {
  if (place !== 'page') return PLACE_TEXT[place]
  const clauses = [SELECT_MODE_NAME]
  const named = target?.trim() ?? ''
  if (named !== '') clauses.push(named)
  clauses.push(LEAVE_HINT)
  return clauses.join(SELECT_LABEL_SEPARATOR)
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
 * What Up and Down say at the ends of the element's chain (plan D30): the
 * same words in all three tabs, spoken because the outline alone is
 * invisible to a screen reader.
 */
export const KEY_MOVE_END_TEXT = Object.freeze({
  topOfPage: 'Top of the page',
  backAtStart: 'Back at the element you started from'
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
 * Browser only: where focus can be in a browser tab, which adds one place to
 * {@link SelectModePlace} – the toolbar while the in-panel prompt dialog stays
 * open, where Esc returns to the dialog, not to the page (design UX-02).
 */
export type BrowserSelectPlace = SelectModePlace | 'toolbarDialog'

/** The toolbar's label while the browser's non-modal dialog stays open (design UX-02). */
const TOOLBAR_DIALOG_TEXT = 'Esc returns to the dialog'

/**
 * The short forms the browser status bar uses only when the full label does
 * not fit (#508 "Narrow tabs", design § Mode label by place) – never at a
 * fixed width. Each still names the key that works from that place.
 */
const SHORT_TEXT: Readonly<Record<BrowserSelectPlace, string>> = {
  page: 'Select · Esc',
  menu: 'Esc closes menu',
  dialog: 'Esc closes dialog',
  toolbar: 'Esc to page',
  toolbarDialog: 'Esc to dialog',
  out: 'Select · click page'
}

/**
 * The browser's mode label for where focus is: {@link selectModeLabel}, plus
 * the toolbar-with-dialog place only the browser has.
 *
 * @param place - Where focus is in the browser tab.
 * @returns The label text.
 *
 * @example
 * ```ts
 * browserSelectLabel('toolbarDialog') // 'Esc returns to the dialog'
 * browserSelectLabel('page') // 'Select mode · Esc to leave'
 * ```
 */
export function browserSelectLabel(place: BrowserSelectPlace): string {
  return place === 'toolbarDialog' ? TOOLBAR_DIALOG_TEXT : selectModeLabel(place)
}

/**
 * The browser label's short form, used only when the full form does not fit
 * the status bar (#508 "Narrow tabs").
 *
 * @param place - Where focus is in the browser tab.
 * @returns The short label, e.g. "Select · Esc".
 */
export function selectModeShortLabel(place: BrowserSelectPlace): string {
  return SHORT_TEXT[place]
}
