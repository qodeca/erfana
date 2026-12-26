// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { textClipboard } from '../../../services/textClipboard'
import type { HoveredWebLink } from '../../../services/terminalHover'
import { logger } from '../../../utils/logger'
import { NOT_DONE_TITLE, revealTerminalFile } from '../../../utils/terminalFileAccess'
import { showErrorToast, showInfoToast } from '../../../utils/toastHelpers'
import type { AppSelection } from './appSelection'
import { openWebLinkIn, warnTerminalLinkNotOpened } from './terminalLinks'

/** What the terminal's right-click menu can do besides the terminal's own copy and paste. */
export interface TerminalMenuActions {
  copyText(text: string): void
  /** Copy what the running program shows as selected */
  copyAppSelection(selection: AppSelection): void
  openWebLink(link: HoveredWebLink, where: 'tab' | 'system'): void
  revealFile(filePath: string): void
}

/**
 * Whether `copied` is the text on the `screen` as the program that drew it would
 * copy it: without the margins, and with the line wraps the program added taken
 * out. So only a line break and the spaces around it may differ (a space or
 * nothing in its place); every other space counts.
 */
function isProgramsOwnCopy(copied: string, screen: string): boolean {
  let rest = copied.trim()
  for (const row of screen.trim().split(/\s*\n\s*/)) {
    if (!rest.startsWith(row)) return false
    rest = rest.slice(row.length).trimStart()
  }
  return rest === ''
}

/**
 * Copy the selection a program drew. Some programs copy it themselves on mouse
 * release; that copy is the better one and stays.
 */
export async function copyAppSelection({ text, visibleOnly }: AppSelection): Promise<void> {
  if (isProgramsOwnCopy(await textClipboard.readText(), text)) return
  const copied = await textClipboard.writeText(text)
  if (copied && visibleOnly) showInfoToast('Text copied', 'Only the visible part was copied.')
}

export const terminalMenuActions: TerminalMenuActions = {
  copyText: (text) => void textClipboard.writeText(text),
  copyAppSelection: (selection) => void copyAppSelection(selection),
  openWebLink: (link, where) => void openWebLinkIn(link, where).catch(warnTerminalLinkNotOpened),
  revealFile: (filePath) =>
    void revealTerminalFile(filePath).catch((error: unknown) => {
      logger.warn('Terminal file not revealed', { error: error instanceof Error ? error.name : typeof error })
      showErrorToast(NOT_DONE_TITLE.reveal, 'Something went wrong. Try again.')
    })
}
