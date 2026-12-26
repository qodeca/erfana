// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Open a file named in the terminal, by a printed path or a `file://` link: main
 * allows it first (`utils/terminalFileAccess`), then it opens in the panel its
 * type needs. No path is logged.
 *
 * @module TerminalPanel/openTerminalFile
 */
import type { DockviewApi } from 'dockview'
import { logger } from '../../../utils/logger'
import { openFileInPanel } from '../../../utils/openFileInPanel'
import { resolvePanelKind } from '../../../utils/resolvePanelKind'
import { mayOpenTerminalFile, NOT_DONE_TITLE } from '../../../utils/terminalFileAccess'
import { showErrorToast, showWarningToast } from '../../../utils/toastHelpers'

/**
 * Open the file. Never rejects: whatever goes wrong is told to the user.
 *
 * @param dockviewApi - The editor area, or `null` before it is ready
 * @param filePath - Absolute path
 * @param line - 1-based line to show
 * @param column - 1-based column to show
 */
export async function openTerminalFile(
  dockviewApi: DockviewApi | null | undefined,
  filePath: string,
  line?: number,
  column?: number
): Promise<void> {
  if (!dockviewApi) {
    logger.warn('Cannot open file: dockviewApi not available')
    showWarningToast('Editor not ready', 'Wait a moment, then select the file again.')
    return
  }
  try {
    if (!(await mayOpenTerminalFile(filePath))) return
    const kind = await resolvePanelKind(filePath)
    if (kind === 'preview') {
      openFileInPanel(dockviewApi, filePath, { kind: 'preview', renderer: 'always' })
    } else {
      // `focusOnReuse: false`: an already-open tab must NOT pull focus out of
      // the terminal the user is typing in (QG-4a finding L-1). A new panel
      // still takes focus.
      //
      // For the same reason an already-open source code tab does not go to the
      // line: `openFileInPanel` sends that jump only when it may take the focus
      // too, because the jump puts the cursor in the editor (#26).
      openFileInPanel(dockviewApi, filePath, {
        kind,
        focusOnReuse: false,
        params: { initialLine: line, initialColumn: column }
      })
    }
    logger.info('Opened file from terminal link', { kind, line, column })
  } catch (error) {
    // The name only: the message can quote the path
    logger.warn('Terminal file not opened', { error: error instanceof Error ? error.name : typeof error })
    showErrorToast(NOT_DONE_TITLE.open, 'Erfana could not open this file. Try again.')
  }
}
