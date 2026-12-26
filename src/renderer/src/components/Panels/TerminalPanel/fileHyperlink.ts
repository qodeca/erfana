// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `file://` hyperlinks a program set (OSC 8), such as the names `ls --hyperlink`
 * prints. Main says which local file one names; from there it is a printed path
 * like any other, with the same question before a file outside the project.
 *
 * @module TerminalPanel/fileHyperlink
 */
import type { TerminalFileLink } from '../../../../../shared/ipc/terminal-link-schema'
import { terminalGateway } from '../../../services/terminalGateway'
import { terminalHover, type HoveredFile } from '../../../services/terminalHover'
import { useProjectStore } from '../../../stores/useProjectStore'
import { showWarningToast } from '../../../utils/toastHelpers'
import { LINK_NOT_OPENED_TITLE, warnTerminalLinkNotOpened } from './linkNotOpened'
import { openTerminalFile } from './openTerminalFile'

const REFUSAL_MESSAGE: Record<Extract<TerminalFileLink, { refused: unknown }>['refused'], string> = {
  host: 'The link points to a file on another computer.',
  invalid: 'The link has no valid file address.'
}

/** Open the file a `file://` hyperlink names. Never rejects: a failure is told to the user. */
export async function openFileHyperlink(url: string): Promise<void> {
  try {
    const target = await terminalGateway.resolveFileLink({ url })
    if ('refused' in target) {
      showWarningToast(LINK_NOT_OPENED_TITLE, REFUSAL_MESSAGE[target.refused])
      return
    }
    await openTerminalFile(useProjectStore.getState().dockviewApi, target.path, target.line, target.column)
  } catch (error) {
    warnTerminalLinkNotOpened(error)
  }
}

/**
 * Report a hovered `file://` hyperlink for the context menu. Its path follows
 * when main has named it; one main refuses is no link for the menu.
 */
export function hoverFileHyperlink(url: string): void {
  const link: HoveredFile = { kind: 'file', text: url, path: null, open: () => void openFileHyperlink(url) }
  terminalHover.enter(link)
  terminalGateway
    .resolveFileLink({ url })
    .then((target) => {
      // The pointer may be elsewhere by now
      if (terminalHover.current !== link) return
      if ('path' in target) terminalHover.enter({ ...link, path: target.path })
      else terminalHover.leave()
    })
    // No path, so no Reveal; a click tries again and reports
    .catch(() => undefined)
}
