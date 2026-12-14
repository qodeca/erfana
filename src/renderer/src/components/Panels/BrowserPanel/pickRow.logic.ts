// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode's words in the browser tab (spec 025, 025-FR-025 to 025-FR-027,
 * 025-FR-061, 025-FR-065; design deck *Guard, pre-warn and failure messages*;
 * #508). Pure: where keyboard focus is for the status bar's mode label (the
 * label's words are `browserSelectLabel`'s, plan D20), each note's words and
 * short form and for how long it shows, and what the tab's polite region
 * says. The target terminal's words live in `terminalTarget/targetWords.ts`.
 */
import { PAGE_CHANGED_NOTICE, STATUS_NOTES } from '../../../../../shared/browser/routingState'
import type { StatusNote } from '../../../stores/useBrowserPickStore'
import { ANNOUNCE_OFF, ANNOUNCE_ON, type BrowserSelectPlace } from '../../../../../shared/selectMode/selectModeCopy'

/**
 * The status bar's item for site requests held while the menu or dialog is
 * open (025-FR-054, S-28): "1 site request waiting", "2 site requests
 * waiting"; null when none waits.
 */
export function heldRequestsText(count: number): string | null {
  if (!Number.isFinite(count) || count < 1) return null
  return count === 1 ? '1 site request waiting' : `${count} site requests waiting`
}

/**
 * Where keyboard focus is, as the mode label names it (025-FR-065's table):
 * `toolbarDialog` is the toolbar or the status bar while the non-modal
 * dialog stays open, where Esc returns to the dialog (design UX-02).
 */
export type PickPlace = 'page' | 'toolbar' | 'toolbarDialog' | 'menu' | 'dialog' | 'out' | 'outMenuClosed' | 'outDialog'

export type { StatusNote }

/** What decides where the mode label says keyboard focus is. */
export interface PickPlaceInput {
  readonly surface: 'none' | 'menu' | 'dialog'
  readonly pageFocused: boolean
  /** Focus is in the tab's own controls (toolbar, menu, dialog). */
  readonly toolbarFocused: boolean
  /** Of those, focus is in the toolbar or the status bar (not the dialog); absent counts as no. */
  readonly inToolbar?: boolean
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
  if (surface === 'dialog') {
    if (!toolbarFocused) return 'outDialog'
    return input.inToolbar === true ? 'toolbarDialog' : 'dialog'
  }
  if (surface === 'menu') return 'menu'
  if (pageFocused) return 'page'
  if (toolbarFocused) return 'toolbar'
  return menuClosedOnLeave ? 'outMenuClosed' : 'out'
}

/**
 * The Select mode place the status bar's label words (design § Mode label by
 * place): every way of being outside the tab reads the same, because no key
 * is named while keys go elsewhere.
 *
 * @param place - Where keyboard focus is
 * @returns The place for `browserSelectLabel` and `selectModeShortLabel`
 */
export function selectPlaceOf(place: PickPlace): BrowserSelectPlace {
  return place === 'outMenuClosed' || place === 'outDialog' ? 'out' : place
}

/** Each note's words: main's status notes and the page-changed notice, one source for both processes (Select mode words). */
export const NOTE_TEXT: Readonly<Record<StatusNote, string>> = Object.freeze({
  loadAPage: STATUS_NOTES.loadAPage.text,
  moveTheMouse: STATUS_NOTES.moveTheMouse.text,
  pageMoved: STATUS_NOTES.pageMoved.text,
  topOfPage: STATUS_NOTES.topOfPage.text,
  backAtStart: STATUS_NOTES.backAtStart.text,
  elementGone: STATUS_NOTES.elementGone.text,
  pageChanged: PAGE_CHANGED_NOTICE
})

/**
 * The short forms of the notes that have one (design § Browser status bar,
 * step 8), used only when the full note does not fit the status bar; a note
 * without one is short enough already.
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
 * How long each note shows, in ms: main's `STATUS_NOTES` durations (025-FR-025
 * and 025-FR-026: 4 s; refinement and guard notes: 2 s), and 4 s for the
 * page-changed notice, which main sends as a notice, not a status note.
 */
export function noteDuration(note: StatusNote): number {
  return note === 'pageChanged' ? PAGE_CHANGED_NOTE_MS : STATUS_NOTES[note].ms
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
const SPOKEN_NOTES: ReadonlySet<StatusNote> = new Set<StatusNote>(['pageChanged', 'elementGone', 'loadAPage', 'topOfPage', 'backAtStart'])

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
