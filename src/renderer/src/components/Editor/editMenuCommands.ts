// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Edit > Undo, Redo and Select All, picked in the app menu.
 *
 * The browser engine's own commands act on the focused text field. Monaco's is
 * an empty stand-in for the text on screen, so there they did nothing. Main runs
 * the engine's command; this adds the editor's own when an editor has the focus.
 */
import type * as monaco from 'monaco-editor'
import type { EditCommand } from '../../../../shared/ipc/app-menu-schema'
import { appMenuGateway } from '../../services/appMenuGateway'

const MONACO_COMMANDS: Readonly<Record<EditCommand, string>> = {
  undo: 'undo',
  redo: 'redo',
  selectAll: 'editor.action.selectAll'
}

let unsubscribe: (() => void) | null = null

/** Starts answering the Edit menu, for the life of the window. Idempotent. */
export function installEditMenuCommands(monacoApi: typeof monaco): void {
  unsubscribe?.()
  unsubscribe = appMenuGateway.onEditCommand((command) => {
    const focused = document.activeElement
    const editor = monacoApi.editor.getEditors().find((candidate) => candidate.getDomNode()?.contains(focused))
    if (editor === undefined) return
    // On Windows and Linux the open menu took the focus, and Monaco's commands go to the focused editor
    editor.focus()
    editor.trigger('menu', MONACO_COMMANDS[command], null)
  })
}
