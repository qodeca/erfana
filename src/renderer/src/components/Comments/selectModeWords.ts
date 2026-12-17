// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode in the Markdown Preview's words (#507, #509; plan S8b): the
 * comment-mode sentences this preview says differently now that its comment
 * mode is Select mode. The shared Select-mode words – the on and off
 * sentences, the mode label, the tooltip – come from
 * `shared/selectMode/selectModeCopy`; this module fills them for the
 * Markdown Preview, and the HTML Preview takes the same sentences with its
 * own click target (plan S8c). `commentCopyWords.ts` reads it (its own half of
 * both tables); kept apart only because of the 500-line ratchet.
 *
 * @module components/Comments/selectModeWords
 */
import {
  ANNOUNCE_OFF,
  ANNOUNCE_ON,
  SELECT_MODE_NAME,
  selectLabelShortenings,
  toggleTooltip,
  type SelectModePlace
} from '../../../../shared/selectMode/selectModeCopy'
import { commentModeShortcutLabel, selectModeShortcutLabel } from './commentCopy'

/** What a click in Select mode is taught to land on (C-16, A-08). */
const CLICK_TARGET = 'a paragraph'

/**
 * The empty drawer's sentence: both ways to a comment.
 *
 * @param clickTarget - What a click is taught to land on: "a paragraph", "a section".
 */
export function selectDrawerNone(clickTarget: string): string {
  return `No comments yet. Select some text and right-click, or turn on ${SELECT_MODE_NAME} and click ${clickTarget}.`
}

/** A target as the mode tab and the menu header name it. */
export interface SelectTarget {
  readonly noun: string
  readonly line: number
}

/** "List item, line 14": the target's kind with a capital, and its line. */
export function selectTargetLabel(target: SelectTarget): string {
  const noun = target.noun === '' ? target.noun : target.noun[0].toUpperCase() + target.noun.slice(1)
  return `${noun}, line ${target.line}`
}

/**
 * The Select-mode tab's forms, longest first (A-03, #507 D20, #530 "The violet
 * label"), which follow focus: on the content they name the outlined target;
 * in the menu they say how to get back; focus in another panel asks for a
 * click on the preview; a dialog has none.
 *
 * @param target - The outlined target, or `null`.
 * @param place - Where focus is; the content by default.
 * @returns `selectLabelShortenings`' list, e.g. ["Select mode · List item, line 14 · Esc to leave", "Select · …"].
 */
export function selectModeTabForms(target: SelectTarget | null, place: SelectModePlace = 'page'): string[] {
  return selectLabelShortenings({ place, surface: 'preview', target: target === null ? null : selectTargetLabel(target) })
}

/**
 * The Select-mode tab at its full length ({@link selectModeTabForms}' first form).
 *
 * @returns e.g. "Select mode · List item, line 14 · Esc to leave", "Esc closes the menu", or `null` for a dialog.
 */
export function selectModeTab(target: SelectTarget | null, place: SelectModePlace = 'page'): string | null {
  return selectModeTabForms(target, place)[0] ?? null
}

/** The previews' Select-mode sentences (the Markdown Preview's click target in `drawerNone`). */
export const MARKDOWN_SELECT_WORDS = {
  /** The same words in all three tabs when the mode turns on and off. */
  modeOn: ANNOUNCE_ON,
  modeOff: ANNOUNCE_OFF,
  /** C-19.1: the toggle's tooltip and the polite sentence while the mode cannot turn on. */
  modeUnavailable: (reason: string): string => `${SELECT_MODE_NAME} is unavailable: ${reason.replace(/\.$/, '')}.`,
  /** P-F21: the empty drawer's button. */
  turnOnMode: `Turn on ${SELECT_MODE_NAME}`,
  /** The empty drawer's sentence: both ways to a comment. */
  drawerNone: selectDrawerNone(CLICK_TARGET),
  /** D6: the toggle's tooltip – the name and both chords, on or off (`aria-pressed` says which). */
  modeTooltip: (_on: boolean): string => toggleTooltip(selectModeShortcutLabel(), commentModeShortcutLabel()),
  /** M33: after a click on commented words, the Select menu's first item. */
  openThread: 'Open thread',
  /** C-10: added to the first keyboard steps (D17: Enter opens the menu). */
  stepHint: ' Enter or Shift+F10 for actions.',
  /** C-10, QG-8 UX-03: the keyboard entry, in one sentence – the shared "on" words, then where focus landed. */
  onAt: (target: string): string => `${ANNOUNCE_ON} ${target}`,
  /** C-16: turning the mode on with words selected only turns it on; the menu is the one way to act on them (#530). */
  onSelected: `${SELECT_MODE_NAME} on. Text is selected – click it, or press Enter, for actions.`
} as const
