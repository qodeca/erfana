// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The keyboard shortcut in an app tooltip's line (#530 QG-9 D-b; design
 * "Find in page ⌘F", the Tooltip card's `<kbd>`): a control's tooltip text
 * keeps the form `formatShortcut` callers write – "Find in page (⌘F)" – so
 * its `aria-description` reads as before; the bubble draws the action, then
 * the shortcut as a `<kbd>` chip, with no brackets.
 *
 * Only a bracketed tail that reads as a shortcut is split off: macOS glyphs
 * ("⌘F", "⇧⌘[", "⌘+"), the spelled-out form ("Ctrl+F", "Ctrl+Shift+F") or a
 * function key ("F12"), or alternatives of those joined by " or " ("Ctrl+R or
 * F5", Reload on Windows and Linux) – one chip each. Any other bracket ("Page
 * width (Phone)") stays text.
 */

/** A tooltip line as the bubble draws it: the words, then one chip per shortcut (none for plain words). */
export interface TooltipLine {
  readonly text: string
  readonly shortcuts: readonly string[]
}

/** macOS glyph modifiers before a key, the Ctrl/Alt/Shift+ spelling, or a function key. */
const SHORTCUT = /^(?:[⌃⌥⇧⌘]+\S+|(?:Ctrl|Alt|Shift)(?:\+\S+)+|F\d{1,2})$/

/** A line that ends in " (shortcut)". */
const TRAILING_BRACKET = /^(.*\S)\s+\(([^()]+)\)$/

/** Joins alternative shortcuts in a tail and between the bubble's chips. */
export const SHORTCUT_OR = ' or '

/**
 * Split a tooltip line into its words and its shortcut.
 *
 * @param line - One line of a control's `data-tip`
 * @returns The words and the shortcuts, or the whole line and no shortcut
 */
export function splitShortcut(line: string): TooltipLine {
  const match = TRAILING_BRACKET.exec(line)
  if (match === null) return { text: line, shortcuts: [] }
  const shortcuts = match[2].split(SHORTCUT_OR)
  if (!shortcuts.every((shortcut) => SHORTCUT.test(shortcut))) return { text: line, shortcuts: [] }
  return { text: match[1], shortcuts }
}

/**
 * The text the open bubble holds for `tip` – words and shortcut separated by a
 * space, lines by `\n` – for a check that reads the bubble.
 *
 * @param tip - A control's `data-tip`
 * @returns e.g. "Find in page ⌘F" for "Find in page (⌘F)", "Reload Ctrl+R or F5" for "Reload (Ctrl+R or F5)"
 */
export function tooltipBubbleText(tip: string): string {
  return tip
    .split('\n')
    .map((line) => {
      const { text, shortcuts } = splitShortcut(line)
      return shortcuts.length === 0 ? text : `${text} ${shortcuts.join(SHORTCUT_OR)}`
    })
    .join('\n')
}
