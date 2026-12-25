// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files named in the terminal, inside the project or not. Main decides: it warns
 * before the first file outside the project and refuses system folders
 * (`file:useFromTerminal`). Here only the outcome is told to the user.
 *
 * @module terminalFileAccess
 */
import { fileGateway } from '../services/fileGateway'
import { showWarningToast } from './toastHelpers'

async function askMain(filePath: string, action: 'open' | 'reveal'): Promise<boolean> {
  const { status } = await fileGateway.useFromTerminal({ filePath, action })
  if (status === 'missing') showWarningToast('File not found', 'The file no longer exists.')
  if (status === 'refused') showWarningToast('File not opened', 'Erfana does not open files in system folders.')
  return status === 'done'
}

/** Whether the file may be opened now; the user may be asked. */
export const mayOpenTerminalFile = (filePath: string): Promise<boolean> => askMain(filePath, 'open')

/** Show the file in Finder, Explorer or the file manager. */
export async function revealTerminalFile(filePath: string): Promise<void> {
  await askMain(filePath, 'reveal')
}
