// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Edit > Undo, Redo and Select All, picked in the app menu.
 *
 * The browser engine's own commands act on the focused text field. Monaco's is
 * an empty stand-in for the text on screen, so there they did nothing. Main runs
 * the engine's command; this adds the editor's own when an editor has the focus.
 *
 * On Windows and Linux main cannot tell this page from a browser tab's
 * `<webview>` page in it. Then it asks for the engine's command here, where
 * `document.activeElement` names the one that has the focus.
 */
import type * as monaco from 'monaco-editor'
import type { EditCommand } from '../../../../shared/ipc/app-menu-schema'
import { appMenuGateway } from '../../services/appMenuGateway'
import { logger } from '../../utils/logger'

const MONACO_COMMANDS: Readonly<Record<EditCommand, string>> = {
  undo: 'undo',
  redo: 'redo',
  selectAll: 'editor.action.selectAll'
}

/** The part of Electron's `<webview>` element used here. */
type WebviewCommands = Readonly<Record<EditCommand, () => void>>

/** The engine's own command, on the page that has the focus: a browser tab's, or this one. */
function runEngineCommand(command: EditCommand, focused: Element | null): void {
  if (focused?.tagName !== 'WEBVIEW') {
    document.execCommand(command)
    return
  }
  try {
    ;(focused as unknown as WebviewCommands)[command]()
  } catch (error) {
    // The element throws until its page is ready; there is nothing to undo or select then
    logger.debug('Edit menu command did not reach the browser page', { command, error: String(error) })
  }
}

let unsubscribe: (() => void) | null = null

/** Starts answering the Edit menu, for the life of the window. Idempotent. */
export function installEditMenuCommands(monacoApi: typeof monaco): void {
  unsubscribe?.()
  unsubscribe = appMenuGateway.onEditCommand(({ command, runEngineCommand: engineToo }) => {
    const focused = document.activeElement
    const editor = monacoApi.editor.getEditors().find((candidate) => candidate.getDomNode()?.contains(focused))
    if (editor === undefined) {
      if (engineToo) runEngineCommand(command, focused)
      return
    }
    // On Windows and Linux the open menu took the focus, and Monaco's commands go to the focused editor
    editor.focus()
    editor.trigger('menu', MONACO_COMMANDS[command], null)
  })
}
