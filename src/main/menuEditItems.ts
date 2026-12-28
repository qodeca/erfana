// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * **Undo**, **Redo** and **Select All** in the Edit menu.
 *
 * WHY THE ROLES ARE NOT ENOUGH. A role acts on the focused text field of the
 * page, and Monaco's is an empty stand-in for the text on screen: the items did
 * nothing in the source editor. So an item does what its role does, and when it
 * was picked in the menu it also tells the main window, which runs the command
 * in the source editor that has the focus – and does nothing without one.
 *
 * Only the window can tell: with a browser tab open, Electron reports every
 * `<webview>` page as focused while the focus is in the window. macOS is not
 * misled: there the role goes to the native view that has the keyboard. On
 * Windows and Linux it would go to the browser tab's page, so the window runs
 * the role's command itself. A key press is left alone, because the page with
 * the keyboard has answered it before the menu gets it, and so does Monaco.
 *
 * @module main/menuEditItems
 */
import { BrowserWindow, Menu, webContents, type MenuItemConstructorOptions } from 'electron'
import { APP_MENU_EVENTS } from '../shared/ipc/app-menu-channels'
import type { EditCommand, EditCommandEvent } from '../shared/ipc/app-menu-schema'
import { appWebContentsKind } from './ipc/appWebContents'
import { pressedAsKey } from './menuTarget'

/**
 * What the built-in role does, where it is certain which page has the focus.
 *
 * @returns `false` when it did nothing: Electron named a `<webview>` page, which says only that the focus is
 * somewhere in the window that holds it
 */
function runRole(command: EditCommand): boolean {
  if (process.platform === 'darwin') {
    Menu.sendActionToFirstResponder(`${command}:`)
    return true
  }
  const focused = webContents.getFocusedWebContents()
  if (focused?.getType() === 'webview') return false
  focused?.[command]()
  return true
}

function editItem(label: string, accelerator: string, command: EditCommand): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: (_item, _window, event) => {
      const ran = runRole(command)
      // With a system panel in front no window of Erfana has the focus
      const page = BrowserWindow.getFocusedWindow()?.webContents
      if (page && !pressedAsKey(event) && appWebContentsKind(page) === 'main') {
        page.send(APP_MENU_EVENTS.editCommand, { command, runEngineCommand: !ran } satisfies EditCommandEvent)
      }
    }
  }
}

/** Undo and Redo, with the labels and keys of the built-in roles. */
export function undoRedoItems(): MenuItemConstructorOptions[] {
  const redoKey = process.platform === 'win32' ? 'Control+Y' : 'Shift+CommandOrControl+Z'
  return [editItem('Undo', 'CommandOrControl+Z', 'undo'), editItem('Redo', redoKey, 'redo')]
}

/** Select All, with the label and key of the built-in role. */
export function selectAllItem(): MenuItemConstructorOptions {
  return editItem('Select All', 'CommandOrControl+A', 'selectAll')
}
