// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * **Open project** / **Change project** in the File menu. The menu only asks:
 * the window runs the same action as its own button, with the save, the
 * questions and the folder picker.
 *
 * Electron cannot rename a menu item, so there are two and one of them shows.
 *
 * @module main/menuProjectItems
 */
import type { BaseWindow, Menu, MenuItemConstructorOptions } from 'electron'
import { FILE_EVENTS } from '../shared/ipc/file-channels'
import { PROJECT_MENU_COPY } from './menuProjectCopy'
import { frontMainWindow, mainWindowOf } from './menuTarget'
import type { ProjectSession } from './services/session/ProjectSession'

const OPEN_ID = 'open-project'
const CHANGE_ID = 'change-project'

/** With a popup in front there is still only one project to open: the main window's. */
function askWindow(target: BaseWindow | undefined): void {
  const window = mainWindowOf(target) ?? frontMainWindow()
  window?.webContents.send(FILE_EVENTS.openProjectCommand)
}

/** What the menu needs of the project session. */
export type FollowedProject = Pick<ProjectSession, 'current' | 'onChange'>

/** The two items, as they are with no project open. */
export function projectMenuItems(): MenuItemConstructorOptions[] {
  const click: MenuItemConstructorOptions['click'] = (_item, window) => askWindow(window)
  return [
    { id: OPEN_ID, label: PROJECT_MENU_COPY.open, visible: true, click },
    { id: CHANGE_ID, label: PROJECT_MENU_COPY.change, visible: false, click }
  ]
}

/**
 * Keeps the shown item in step with the open project.
 *
 * @returns Stops following the project
 */
export function followProjectInMenu(menu: Menu, session: FollowedProject): () => void {
  const show = (hasProject: boolean): void => {
    const open = menu.getMenuItemById(OPEN_ID)
    const change = menu.getMenuItemById(CHANGE_ID)
    if (open !== null) open.visible = !hasProject
    if (change !== null) change.visible = hasProject
  }
  show(session.current() !== null)
  return session.onChange((_previous, next) => show(next !== null))
}
