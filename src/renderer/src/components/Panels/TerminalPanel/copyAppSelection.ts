// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Copy the text a program shows as selected: the menu's Copy and the copy key.
 *
 * Some programs copy it themselves on mouse release; that copy is the better
 * one and stays. A program copies the text without the margins and with the line
 * wraps it added taken out, so only a line break and the spaces around it may
 * differ from the screen (a space or nothing in its place); every other space
 * counts.
 *
 * @module TerminalPanel/copyAppSelection
 */
import { textClipboard } from '../../../services/textClipboard'
import { showWarningToast } from '../../../utils/toastHelpers'
import type { AppSelection } from './appSelection'

const rowsOf = (screen: string): string[] => screen.trim().split(/\s*\n\s*/)

/** Where the rows end in `copied` when they start at `from`, or -1 when they do not stand there. */
function endOfRows(copied: string, rows: readonly string[], from: number): number {
  let at = from
  for (const [i, row] of rows.entries()) {
    if (i > 0) while (/\s/.test(copied.charAt(at))) at++
    if (!copied.startsWith(row, at)) return -1
    at += row.length
  }
  return at
}

/** Whether `copied` is the text on the `screen` as the program that drew it would copy it. */
function isProgramsOwnCopy(copied: string, screen: string): boolean {
  const text = copied.trim()
  return endOfRows(text, rowsOf(screen), 0) === text.length
}

/**
 * Whether `copied` is the whole of a selection that is only partly visible: the
 * text on the `screen` and more. A drag scrolls one way, so the visible rows are
 * its start or its end; in the middle they stand in some older text by chance.
 */
function holdsMoreThan(copied: string, screen: string): boolean {
  const text = copied.trim()
  const rows = rowsOf(screen)
  // One row, often one word, stands in an older text by chance
  if (rows.length < 2) return false
  for (let from = text.indexOf(rows[0]); from !== -1; from = text.indexOf(rows[0], from + 1)) {
    const end = endOfRows(text, rows, from)
    if (end !== -1 && (from === 0) !== (end === text.length)) return true
  }
  return false
}

/**
 * Copy the selection, unless the program already did.
 *
 * @param selection - What the program shows as selected
 */
export async function copyAppSelection({ text, visibleOnly }: AppSelection): Promise<void> {
  const present = await textClipboard.readText()
  if (visibleOnly ? holdsMoreThan(present, text) : isProgramsOwnCopy(present, text)) return
  const copied = await textClipboard.writeText(text)
  if (copied && visibleOnly) {
    showWarningToast('Only part of the text was copied', 'The rows that scrolled away are missing. Copy them separately.')
  }
}
