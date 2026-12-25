// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `file:useFromTerminal` - open or reveal a file named in the terminal, inside
 * the project or not.
 *
 * Main asks, not the renderer: the first file outside the project shows a
 * native warning, and only an "Open" there lets files outside in
 * (`services/outsideFiles`). After that no question is asked until the window's
 * process ends (owner decision 2026-12-25). System folders stay refused.
 */
import { BrowserWindow, dialog, shell } from 'electron'
import { realpath, stat } from 'fs/promises'
import { FILE_CHANNELS } from '../../shared/ipc/file-channels'
import { payloadArgs, UseFromTerminalRequestSchema, type UseFromTerminalResult } from '../../shared/ipc/file-schema'
import { logger } from '../services/LoggingService'
import { outsideFiles } from '../services/outsideFiles'
import type { ProjectSession } from '../services/session/ProjectSession'
import { isInsideRoot, normaliseResolved } from '../utils/pathCompare'
import { isSystemPath } from '../utils/systemPathBlock'
import { registerConfinedHandle } from './confinement/registerConfinedHandle'
import { defaultConfinementDeps } from './confinement/resolveConfinedPath'
import { isTrustedSender } from './senderValidation'

const OPEN_BUTTON = 1

/** The path as a message may show it: no control or direction-changing characters. */
const printable = (filePath: string): string => filePath.replace(/\p{C}/gu, '\uFFFD')

/** The native warning; `false` when there is no window to ask on. */
async function askOnWindow(sender: Electron.WebContents, filePath: string): Promise<boolean> {
  const window = BrowserWindow.fromWebContents(sender)
  if (!window) return false
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['Cancel', 'Open'],
    defaultId: 0,
    cancelId: 0,
    message: 'Open a file outside this project?',
    detail: `${printable(filePath)}\n\nIt opens like a project file, so your changes are saved to it. Erfana asks only once per session.`
  })
  return response === OPEN_BUTTON
}

/** What {@link registerOutsideFileHandlers} asks; the defaults are the app's. */
export interface OutsideFileDeps {
  /** The warning; true when the user accepts */
  readonly ask: (sender: Electron.WebContents, filePath: string) => Promise<boolean>
  /** Whether any spelling of the path lies where nothing may be opened */
  readonly isBlocked: (spellings: readonly string[]) => boolean
}

const APP_DEPS: OutsideFileDeps = {
  ask: askOnWindow,
  isBlocked: (spellings) => isSystemPath(spellings, process.platform, process.env)
}

export function registerOutsideFileHandlers(
  session: ProjectSession,
  { ask, isBlocked }: OutsideFileDeps = APP_DEPS
): void {
  let accepted = false
  let asking = false

  registerConfinedHandle(
    FILE_CHANNELS.useFromTerminal,
    {
      schema: payloadArgs(UseFromTerminalRequestSchema),
      paths: { filePath: { arg: 0, key: 'filePath', mode: 'external', check: 'none' } },
      senderGate: { allow: isTrustedSender, denied: (): UseFromTerminalResult => ({ status: 'refused' }) },
      onRefusal: (): UseFromTerminalResult => ({ status: 'refused' }),
      handler: async ({ session: snapshot, sender }, [{ action }], { filePath }): Promise<UseFromTerminalResult> => {
        const { requested } = filePath
        let real: string
        try {
          real = normaliseResolved(await realpath(requested), defaultConfinementDeps)
          if (!(await stat(real)).isFile()) return { status: 'refused' }
        } catch {
          return { status: 'missing' }
        }
        if (isBlocked([requested, real])) return { status: 'refused' }

        if (action === 'reveal') {
          shell.showItemInFolder(real)
          return { status: 'done' }
        }
        if (snapshot && isInsideRoot(real, snapshot.realRoot, snapshot.caseSensitive)) return { status: 'done' }
        if (!accepted) {
          // One question at a time; a second click while it is open does nothing
          if (asking) return { status: 'cancelled' }
          asking = true
          try {
            accepted = await ask(sender, requested)
          } finally {
            asking = false
          }
          if (!accepted) return { status: 'cancelled' }
        }
        outsideFiles.allow(requested, real)
        logger.info('Opened a file outside the project')
        return { status: 'done' }
      }
    },
    session
  )
}
