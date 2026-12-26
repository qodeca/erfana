// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files named in the terminal, inside the project or not. Main decides: it warns
 * before the first file outside the project and refuses system folders
 * (`file:useFromTerminal`). Here only the outcome is told to the user.
 *
 * @module terminalFileAccess
 */
import type { UseFromTerminalRequest, UseFromTerminalResult } from '../../../shared/ipc/file-schema'
import { fileGateway } from '../services/fileGateway'
import { showWarningToast } from './toastHelpers'

type Action = UseFromTerminalRequest['action']
/** The answers the user is told about; `done` and `cancelled` need no words. */
type Refusal = Exclude<UseFromTerminalResult['status'], 'done' | 'cancelled'>

/** The toast title when the file did not open, or was not shown in its folder. */
export const NOT_DONE_TITLE: Record<Action, string> = { open: 'File not opened', reveal: 'File not shown' }

const VERB: Record<Action, string> = { open: 'open', reveal: 'show' }

/** What to do instead; for a reveal the user is already looking for the folder, so there is nothing to add. */
const NETWORK_WAY_OUT: Record<Action, string> = {
  open: ' Copy it into the project, or open it in another app.',
  reveal: ''
}

const REFUSAL_TOAST: Record<Refusal, (action: Action) => readonly [title: string, message: string]> = {
  missing: () => ['File not found', 'The file no longer exists.'],
  folder: () => ['Folder not opened', 'Erfana opens files only. Right-click the link to reveal the folder.'],
  denied: (action) => [
    NOT_DONE_TITLE[action],
    `You do not have permission to ${VERB[action]} this file. Change its permissions, then try again.`
  ],
  system: (action) => [NOT_DONE_TITLE[action], 'Erfana does not use files in system folders.'],
  'no-project': (action) => [NOT_DONE_TITLE[action], 'Open a project first.'],
  network: (action) => [
    NOT_DONE_TITLE[action],
    `Erfana does not ${VERB[action]} files on a network location outside the project.${NETWORK_WAY_OUT[action]}`
  ],
  refused: (action) => [NOT_DONE_TITLE[action], `This is not a file that Erfana can ${VERB[action]}.`]
}

async function askMain(filePath: string, action: Action): Promise<boolean> {
  const { status, linkTo } = await fileGateway.useFromTerminal({ filePath, action })
  if (status === 'done') {
    // Main asks once per session; behind a link, say each time where the changes go
    if (linkTo !== undefined) showWarningToast('This name is a link', `Your changes are saved to ${linkTo}.`)
    return true
  }
  if (status !== 'cancelled') showWarningToast(...REFUSAL_TOAST[status](action))
  return false
}

/** Whether the file may be opened now; the user may be asked. */
export const mayOpenTerminalFile = (filePath: string): Promise<boolean> => askMain(filePath, 'open')

/** Show the file in Finder, Explorer or the file manager. */
export async function revealTerminalFile(filePath: string): Promise<void> {
  await askMain(filePath, 'reveal')
}
