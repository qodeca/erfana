// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode's words in the browser tab (spec 025, 025-FR-025 to 025-FR-027,
 * 025-FR-061, 025-FR-065; design deck *Guard, pre-warn and failure messages*;
 * #508, #530 "The violet label"). Pure: where keyboard focus is for the violet
 * label (the words are `selectLabelShortenings`', plan D20), the label's forms
 * for the tab now ({@link browserLabelForms}), each note's words and short form
 * and for how long it shows, and what the tab's polite region says. The target
 * terminal's words live in `services/prompts/sendWords.ts`.
 */
import { PAGE_CHANGED_NOTICE, STATUS_NOTES } from '../../../../../shared/browser/routingState'
import type { StatusNote } from '../../../stores/useBrowserPickStore'
import {
  ANNOUNCE_OFF,
  ANNOUNCE_ON,
  selectLabelShortenings,
  type BrowserSelectPlace,
  type SelectNote,
  type SelectTargetParts
} from '../../../../../shared/selectMode/selectModeCopy'

/**
 * What the tab's polite region says while site requests are held behind the
 * open Select menu or dialog (025-FR-054, S-28, #530 plan T10): "1 site
 * request waiting", "2 site requests waiting"; null when none waits.
 */
export function heldRequestsText(count: number): string | null {
  if (!Number.isFinite(count) || count < 1) return null
  return count === 1 ? '1 site request waiting' : `${count} site requests waiting`
}

/**
 * Where keyboard focus is, as the mode label names it (025-FR-065's table).
 * The prompt dialog is modal (#530), so focus is in it or out of the window.
 */
export type PickPlace = 'page' | 'toolbar' | 'menu' | 'dialog' | 'out' | 'outMenuClosed' | 'outDialog'

export type { StatusNote }

/** What decides where the mode label says keyboard focus is. */
export interface PickPlaceInput {
  readonly surface: 'none' | 'menu' | 'dialog'
  readonly pageFocused: boolean
  /** Focus is in the tab's own controls (toolbar, menu, dialog). */
  readonly toolbarFocused: boolean
  /** Focus left the tab while the Select menu was open, which closed it (025-FR-065). */
  readonly menuClosedOnLeave: boolean
}

/**
 * Where keyboard focus is, as the mode label names it (025-FR-065's table).
 *
 * @param input - {@link PickPlaceInput}
 * @returns The place
 */
export function pickPlace(input: PickPlaceInput): PickPlace {
  const { surface, pageFocused, toolbarFocused, menuClosedOnLeave } = input
  if (surface === 'dialog') return toolbarFocused ? 'dialog' : 'outDialog'
  if (surface === 'menu') return 'menu'
  if (pageFocused) return 'page'
  if (toolbarFocused) return 'toolbar'
  return menuClosedOnLeave ? 'outMenuClosed' : 'out'
}

/**
 * The Select mode place the status bar's label words (design § Mode label by
 * place): every way of being outside the tab reads the same, because no key
 * is named while keys go elsewhere – the toolbar included (#530 QG M6: there
 * is no toolbar place).
 *
 * @param place - Where keyboard focus is
 * @returns The place for `browserSelectLabel` and `selectLabelShortenings`
 */
export function selectPlaceOf(place: PickPlace): BrowserSelectPlace {
  return place === 'outMenuClosed' || place === 'outDialog' || place === 'toolbar' ? 'out' : place
}

/** Each note's words: main's status notes and the page-changed notice, one source for both processes (Select mode words). */
export const NOTE_TEXT: Readonly<Record<StatusNote, string>> = Object.freeze({
  loadAPage: STATUS_NOTES.loadAPage.text,
  moveTheMouse: STATUS_NOTES.moveTheMouse.text,
  pageMoved: STATUS_NOTES.pageMoved.text,
  topOfPage: STATUS_NOTES.topOfPage.text,
  backAtStart: STATUS_NOTES.backAtStart.text,
  noChild: STATUS_NOTES.noChild.text,
  firstSibling: STATUS_NOTES.firstSibling.text,
  lastSibling: STATUS_NOTES.lastSibling.text,
  elementGone: STATUS_NOTES.elementGone.text,
  pageChanged: PAGE_CHANGED_NOTICE
})

/**
 * The short forms of the notes that have one (#530 "The violet label": a note
 * takes its short form before "Select mode" shortens), used only when the full
 * note does not fit; a note without one is short enough already.
 */
export const NOTE_SHORT_TEXT: Readonly<Partial<Record<StatusNote, string>>> = Object.freeze({
  moveTheMouse: 'Nothing to select here',
  pageMoved: 'Page moved – click again',
  elementGone: 'Element gone – select again',
  pageChanged: 'Page changed – select again'
})

/** How long the page-changed notice shows (025-FR-053). */
const PAGE_CHANGED_NOTE_MS = 4000

/**
 * How long each note shows, in ms: main's `STATUS_NOTES` durations – 4 s for
 * every note, the violet label's rule (#530: a note takes the target's place
 * for 4 s) – and 4 s for the page-changed notice, which main sends as a
 * notice, not a status note.
 */
export function noteDuration(note: StatusNote): number {
  return note === 'pageChanged' ? PAGE_CHANGED_NOTE_MS : STATUS_NOTES[note].ms
}

/** "Capturing…" while a capture is taken: a note in the label, as the others (#530 #browser-note). */
const CAPTURING_NOTE: SelectNote = { text: 'capturing…', short: 'capturing…' }

/** "Page paused" as the page freezes under a held capture, once per Select session: a note like "Capturing…" (QG-9 D-c). */
const PAUSED_NOTE: SelectNote = { text: 'page paused', short: 'page paused' }

/** How long "Page paused" holds the label – every note's 4 s. */
export const PAUSED_NOTE_MS = PAGE_CHANGED_NOTE_MS

/** A sentence as a clause in the middle of the label: "The page moved – click again" → "the page moved – click again". */
export function asClause(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? `${text[0].toLowerCase()}${text.slice(1)}` : text
}

/** The size at the end of a hover label: `… 120 × 40`. */
const LABEL_SIZE = /^(.*\S) (\d+ × \d+)$/

/**
 * A hover label (`tag#id.class.class W × H`, 025-FR-026) in parts, so the
 * violet label can drop its class names, then its id, when it does not fit.
 *
 * @example
 * ```ts
 * targetParts('article#main.card.wide 344 × 193') // { name: 'article', id: 'main', classes: ['card', 'wide'], size: '344 × 193' }
 * ```
 */
export function targetParts(label: string): SelectTargetParts {
  const sized = LABEL_SIZE.exec(label)
  const name = sized === null ? label : sized[1]
  const size = sized === null ? undefined : sized[2]
  const cut = name.search(/[#.]/)
  if (cut <= 0) return { name, ...(size === undefined ? {} : { size }) }
  const tokens = name.slice(cut).match(/[#.][^#.]*/g) ?? []
  const id = tokens.find(token => token.startsWith('#'))?.slice(1)
  const classes = tokens.filter(token => token.startsWith('.')).map(token => token.slice(1))
  return { name: name.slice(0, cut), ...(id === undefined ? {} : { id }), classes, ...(size === undefined ? {} : { size }) }
}

/** What the browser's violet label is about now. */
export interface BrowserLabelInput {
  /** Select mode is on. */
  readonly on: boolean
  /** A capture is held (the menu or the dialog is open), which keeps the label after the mode ended under it. */
  readonly held: boolean
  readonly place: PickPlace
  readonly note: StatusNote | null
  readonly capturing: boolean
  /** "Page paused" shows for its 4 s (`SelectLabelRow` times it, once per Select session). */
  readonly paused?: boolean
  /** The outlined element's hover label, `tag#id.classes W × H`. */
  readonly hover: string | null
}

/** The note that takes the target's place: "Capturing…", then "Page paused", then main's note; `null` for none. */
function labelNote(input: BrowserLabelInput): SelectNote | null {
  if (input.capturing) return CAPTURING_NOTE
  if (input.paused === true) return PAUSED_NOTE
  if (input.note === null) return null
  return { text: asClause(NOTE_TEXT[input.note]), short: asClause(NOTE_SHORT_TEXT[input.note] ?? NOTE_TEXT[input.note]) }
}

/**
 * The violet label's forms, longest first (#530 "The violet label", browser
 * column): none while Select mode is off or a dialog is open; "Esc closes the
 * menu" with the menu open; "click the page to continue" with focus outside
 * the page's tab or in its toolbar (QG M6); on the page "Capturing…", "Page
 * paused" or a note for its time, else the outlined element in the browser's
 * words. Fit with `useSelectLabelFit`.
 *
 * @param input - {@link BrowserLabelInput}
 * @returns The forms; empty for no label
 */
export function browserLabelForms(input: BrowserLabelInput): string[] {
  if (!input.on && !input.held) return []
  const place = selectPlaceOf(input.place)
  if (place !== 'page') return selectLabelShortenings({ place, surface: 'browser' })
  const note = labelNote(input)
  if (note !== null) return selectLabelShortenings({ place: 'note', note, surface: 'browser' })
  return selectLabelShortenings({ place: 'page', target: input.hover === null || input.hover === '' ? null : targetParts(input.hover), surface: 'browser' })
}

/** What the tab's hidden polite region speaks about (design § Announcements, plan D15, D30). Hover labels are not in it. */
export interface PickAnnounceFacts {
  readonly on: boolean
  readonly frozen: boolean
  readonly captureId: string | null
  /** "Capturing…" is said each time a capture starts (M9). */
  readonly capturing: boolean
  readonly note: StatusNote | null
  readonly noteSeq: number
  /** The label a key last outlined (Up, Down, the keyboard start), never a pointer hover's (plan D30). */
  readonly keyLabel: string | null
  readonly keySeq: number
  /** "Sent {action} to {terminal}" after a successful send – the only sign of it (plan D24). */
  readonly sent: string | null
  /** Bumped with every send, so a second identical send is said again. */
  readonly sentSeq: number
}

/**
 * The notes said whenever they show: the page change drops the capture as it
 * shows, the key-walk ends answer a key press that otherwise seems to do
 * nothing (plan D30), and the others answer a press that did nothing.
 */
const SPOKEN_NOTES: ReadonlySet<StatusNote> = new Set<StatusNote>(['pageChanged', 'elementGone', 'loadAPage', 'topOfPage', 'backAtStart', 'noChild', 'firstSibling', 'lastSibling'])

/** A sentence's words with its full stop (OD-9), never two. */
function sentence(text: string): string {
  return text.endsWith('.') || text.endsWith('…') ? text : `${text}.`
}

/**
 * A size as a screen reader says it: "101 × 18" → "101 by 18".
 *
 * @param size - Main's `{w} × {h}`
 * @returns The spoken size
 */
export function spokenSize(size: string): string {
  return size.replace(/\s*×\s*/, ' by ')
}

/**
 * What the tab's polite region says as the pick state moves from `prev` to
 * `next`, or `null` for nothing (plan D15, D30; M9): the send, the notes
 * above, the element a key outlined, "Capturing…" for each capture, "Page
 * paused." once per Select session, and Select mode on and off.
 *
 * @param prev - The facts last spoken about
 * @param next - The facts now
 * @param pausedSaid - "Page paused." was said already in this Select session
 * @returns The sentence, with its full stop (OD-9), or `null`
 *
 * @example
 * ```ts
 * pickAnnouncement({ ...idle }, { ...idle, on: true }) // ANNOUNCE_ON
 * ```
 */
export function pickAnnouncement(prev: PickAnnounceFacts, next: PickAnnounceFacts, pausedSaid = false): string | null {
  if (next.sent !== null && next.sentSeq !== prev.sentSeq) return sentence(next.sent)
  const newNote = next.note !== null && next.noteSeq !== prev.noteSeq ? next.note : null
  if (newNote !== null && SPOKEN_NOTES.has(newNote)) return sentence(NOTE_TEXT[newNote])
  if (next.keySeq !== prev.keySeq && next.keyLabel !== null) return sentence(spokenSize(next.keyLabel))
  if (next.capturing && !prev.capturing) return 'Capturing…'
  const sameCapture = next.captureId !== null && next.captureId === prev.captureId
  if (sameCapture && next.frozen && !prev.frozen && !pausedSaid) return 'Page paused.'
  if (next.on && !prev.on) return ANNOUNCE_ON
  if (!next.on && prev.on) return ANNOUNCE_OFF
  return null
}
