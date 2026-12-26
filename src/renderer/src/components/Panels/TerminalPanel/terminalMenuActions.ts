// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { textClipboard } from '../../../services/textClipboard'
import type { HoveredWebLink } from '../../../services/terminalHover'
import { logger } from '../../../utils/logger'
import { NOT_DONE_TITLE, revealTerminalFile } from '../../../utils/terminalFileAccess'
import { showErrorToast } from '../../../utils/toastHelpers'
import type { AppSelection } from './appSelection'
import { copyAppSelection } from './copyAppSelection'
import { openWebLinkIn, warnTerminalLinkNotOpened } from './terminalLinks'

/** What the terminal's right-click menu can do besides the terminal's own copy and paste. */
export interface TerminalMenuActions {
  copyText(text: string): void
  /** Copy what the running program shows as selected */
  copyAppSelection(selection: AppSelection): void
  openWebLink(link: HoveredWebLink, where: 'tab' | 'system'): void
  revealFile(filePath: string): void
}

export const terminalMenuActions: TerminalMenuActions = {
  copyText: (text) => void textClipboard.writeText(text),
  copyAppSelection: (selection) => void copyAppSelection(selection),
  openWebLink: (link, where) => void openWebLinkIn(link, where).catch(warnTerminalLinkNotOpened),
  revealFile: (filePath) =>
    void revealTerminalFile(filePath).catch((error: unknown) => {
      logger.warn('Terminal file not revealed', { error: error instanceof Error ? error.name : typeof error })
      showErrorToast(NOT_DONE_TITLE.reveal, 'Erfana could not show this file. Try again.')
    })
}
