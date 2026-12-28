// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The tree's name dialogs, asking the disk whether a name is free before they
 * close (DT-014): a taken name is an inline error, and what was typed stays.
 *
 * The disk, not the tree: the tree leaves out hidden and excluded items. Main
 * still refuses a name that is taken in between.
 *
 * All of them name the folder in the same short form ({@link shownFolder}).
 */
import { getDirname } from '../../../utils/fileUtils'
import type { Dialogs, MenuContext } from './types'

const MARKDOWN_NAME = /\.(md|markdown)$/

/** The name `file:createFile` gives a new file: it adds `.md` when there is no Markdown extension. */
const createdFileName = (name: string): string => (MARKDOWN_NAME.test(name) ? name : `${name}.md`)

/** How the name dialogs show a folder: its path below the project, `/` for the project itself. */
export function shownFolder(folderPath: string, projectPath: string | null): string {
  return projectPath ? folderPath.replace(projectPath, '') || '/' : '/'
}

/**
 * @param dialogs - The app's dialogs
 * @param projectPath - The open project; a create dialog's `parentPath` is relative to it
 * @param api - Asks main for a conflict in a folder
 */
export function withNameCheck(
  dialogs: Dialogs,
  projectPath: string | null,
  api: Pick<MenuContext['api'], 'checkConflict'>
): Dialogs {
  const isTaken = (targetParentPath: string, itemName: string): Promise<boolean> =>
    api.checkConflict({ targetParentPath, itemName })
  const createFolder = (relative: string): string => `${projectPath ?? ''}${relative === '/' ? '' : relative}`

  return {
    ...dialogs,
    showNewFile: (opts) =>
      dialogs.showNewFile({
        ...opts,
        isNameTaken: (name) => isTaken(createFolder(opts.parentPath), createdFileName(name))
      }),
    showNewFolder: (opts) =>
      dialogs.showNewFolder({ ...opts, isNameTaken: (name) => isTaken(createFolder(opts.parentPath), name) }),
    showRename: (opts) =>
      dialogs.showRename({
        ...opts,
        parentPath: shownFolder(opts.parentPath, projectPath),
        // The item's own name in other letter case is not a conflict; main tells it from another item's
        isNameTaken: async (name) =>
          name.toLowerCase() !== opts.currentName.toLowerCase() && (await isTaken(getDirname(opts.itemPath), name))
      })
  }
}
