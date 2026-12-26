// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { textClipboard } from '../../../services/textClipboard'
import type { HoveredWebLink } from '../../../services/terminalHover'
import { logger } from '../../../utils/logger'
import { NOT_DONE_TITLE, revealTerminalFile } from '../../../utils/terminalFileAccess'
import { showErrorToast } from '../../../utils/toastHelpers'
import { openWebLinkIn, warnTerminalLinkNotOpened } from './terminalLinks'

/** What the terminal's right-click menu can do besides the terminal's own copy and paste. */
export interface TerminalMenuActions {
  copyText(text: string): void
  /** Copy what the running program shows as selected */
  copyAppSelection(text: string): void
  openWebLink(link: HoveredWebLink, where: 'tab' | 'system'): void
  revealFile(filePath: string): void
}

/**
 * Some programs copy their selection themselves on mouse release, without their
 * own line wraps and margins; when the clipboard holds that same text, it is the
 * better copy and stays.
 */
export async function copyAppSelection(text: string): Promise<void> {
  const bare = (value: string): string => value.replace(/\s+/g, '')
  if (bare(await textClipboard.readText()) === bare(text)) return
  await textClipboard.writeText(text)
}

export const terminalMenuActions: TerminalMenuActions = {
  copyText: (text) => void textClipboard.writeText(text),
  copyAppSelection: (text) => void copyAppSelection(text),
  openWebLink: (link, where) => void openWebLinkIn(link, where).catch(warnTerminalLinkNotOpened),
  revealFile: (filePath) =>
    void revealTerminalFile(filePath).catch((error: unknown) => {
      logger.warn('Terminal file not revealed', { error: error instanceof Error ? error.name : typeof error })
      showErrorToast(NOT_DONE_TITLE.reveal, 'Something went wrong. Try again.')
    })
}
