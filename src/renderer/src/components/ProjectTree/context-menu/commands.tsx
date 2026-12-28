// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Context Menu Commands
 *
 * Command pattern implementation for context menu actions.
 * Each command encapsulates an operation with its dependencies injected via MenuContext.
 *
 * Command Classes:
 * - CutCommand, CopyCommand: Clipboard operations
 * - PasteIntoDirectoryCommand: Paste with conflict checking (file rows: fileRowCommands.ts)
 * - RenameFileCommand, RenameDirectoryCommand: Rename with duplicate detection
 * - DeleteFileCommand, DeleteDirectoryCommand: in deleteCommands.ts (Recycle Bin / Trash)
 * - NewFileInDirectoryCommand, NewFolderInDirectoryCommand: Create operations
 *
 * All commands are testable via dependency injection (MenuContext).
 */

import { Edit, FilePlus, FolderPlus, FileInput, FolderOpen, FileCode, ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'
import type { IMenuItem, MenuContext, FileNode, FileNodeDirectory, FileNodeFile } from './types'
import { isMacOS, isWindows } from '../../../utils/platform'
import { getDirname } from '../../../utils/fileUtils'
import { formatPasteFailure, loggableError } from '../../../utils/errorUtils'
import { logger } from '../../../utils/logger'
import { shownFolder } from './nameCheck'
import { trashCopy } from './treeDelete'
import { CLIPBOARD_ICON_NAMES, clipboardIcon, clipboardShortcut } from '../../ContextMenu/clipboardMenuItems'
import type { MenuIconName } from '../../../../../shared/menuLayer/menuIconNames'

/**
 * Base class for all commands
 * Provides toMenuItem() conversion and common structure
 */
export abstract class CommandBase {
  abstract label: string
  icon?: ReactNode
  /** The icon's registry name, for the menu drawn in the menu layer over a live page (#530 slice 12) */
  iconName?: MenuIconName
  danger?: boolean
  /** The key that does the same from the tree (see `clipboardShortcut`) */
  shortcut?: string

  constructor(protected ctx: MenuContext, protected node: FileNode) {}

  abstract execute(): Promise<void> | void

  toMenuItem(): IMenuItem {
    return {
      label: this.label,
      icon: this.icon,
      iconName: this.iconName,
      danger: this.danger,
      // The project root's keys are not wired (it is never cut, copied or
      // deleted from the keyboard), so its menu shows no hint it cannot keep.
      shortcut: this.node.path === this.ctx.projectPath ? undefined : this.shortcut,
      execute: () => this.execute()
    }
  }
}

/* ========== Clipboard Commands (Cut/Copy/Paste) ========== */

/**
 * Cut command - marks item for move operation
 */
export class CutCommand extends CommandBase {
  label = 'Cut'
  icon = clipboardIcon('cut')
  iconName: MenuIconName = CLIPBOARD_ICON_NAMES.cut
  shortcut = clipboardShortcut('cut')

  execute(): void {
    this.ctx.clipboard.cut(this.node.path, this.node.name, this.node.type)
    this.ctx.toast({
      type: 'info',
      title: 'Cut',
      message: `"${this.node.name}" ready to move`
    })
  }
}

/**
 * Copy command - marks item for copy operation
 */
export class CopyCommand extends CommandBase {
  label = 'Copy'
  icon = clipboardIcon('copy')
  iconName: MenuIconName = CLIPBOARD_ICON_NAMES.copy
  shortcut = clipboardShortcut('copy')

  execute(): void {
    this.ctx.clipboard.copy(this.node.path, this.node.name, this.node.type)
    this.ctx.toast({
      type: 'info',
      title: 'Copied',
      message: `"${this.node.name}" ready to paste`
    })
  }
}

/**
 * Asks before a move takes the place of an item in the target folder – the one
 * question for a pasted cut and for a drag inside the tree.
 *
 * @param targetPath - The folder the item goes to
 * @returns `free` when nothing is in the way, or the check failed: main then refuses a taken name
 */
export async function askToReplace(
  { api, dialogs }: { api: Pick<MenuContext['api'], 'checkConflict'>; dialogs: Pick<MenuContext['dialogs'], 'showConfirm'> },
  targetPath: string,
  item: { name: string }
): Promise<'free' | 'replace' | 'cancel'> {
  try {
    if (!(await api.checkConflict({ targetParentPath: targetPath, itemName: item.name }))) return 'free'
    const confirmed = await dialogs.showConfirm({
      title: 'Replace Item',
      message: `An item named "${item.name}" already exists in the target folder. Do you want to replace it? The old item goes to ${trashCopy().place}.`,
      confirmLabel: 'Replace',
      cancelLabel: 'Cancel',
      danger: true
    })
    return confirmed ? 'replace' : 'cancel'
  } catch (error) {
    logger.warn('Name check before a move failed', { error: loggableError(error)?.message })
    return 'free'
  }
}

/**
 * Paste command - executes clipboard operation into target directory
 * Handles conflict detection for cut (move) operations
 */
export class PasteIntoDirectoryCommand extends CommandBase {
  label = 'Paste'
  icon = clipboardIcon('paste')
  iconName: MenuIconName = CLIPBOARD_ICON_NAMES.paste
  shortcut = clipboardShortcut('paste')

  constructor(ctx: MenuContext, node: FileNode) {
    super(ctx, node)
  }

  /** The folder the item lands in: this folder. */
  protected targetPath(): string {
    return this.node.path
  }

  async execute(): Promise<void> {
    const { clipboard } = this.ctx
    const targetPath = this.targetPath()
    // Read before the paste: a cut that worked empties the clipboard
    const isMove = clipboard.getOperation() === 'cut'
    const movedPath = isMove ? clipboard.itemPath : null
    const isFile = clipboard.itemType === 'file'
    let replaceExisting = false

    // Only a move asks; a copy gets a free name of its own
    if (isMove && clipboard.itemPath && clipboard.itemName) {
      // Cut and pasted where it already is: nothing to do. Both paths come from the tree, in one spelling
      if (getDirname(clipboard.itemPath) === targetPath) return
      const answer = await askToReplace(this.ctx, targetPath, { name: clipboard.itemName })
      if (answer === 'cancel') return
      replaceExisting = answer === 'replace'
    }

    try {
      const result = await this.ctx.withWatcherPause(async () => {
        const paste = (): ReturnType<typeof clipboard.paste> => clipboard.paste(targetPath, replaceExisting)
        const res = await (movedPath ? this.ctx.moveWithTabs(movedPath, paste, ({ newPath }) => newPath) : paste())
        if (res.success && this.ctx.projectPath) {
          await this.ctx.refreshProjectTree()
        }
        return res
      })

      if (result.success) {
        this.ctx.onGitRefresh?.()
        if (result.isSymlink && !isMove && isFile) {
          // Main copies what a file link points to; only a folder link stays a link
          this.ctx.toast({
            type: 'warning',
            title: 'Link copied as a file',
            message: 'You copied a symbolic link. The copy is a normal file with the same content.'
          })
        } else if (result.isSymlink) {
          const op = isMove ? 'Moved' : 'Copied'
          this.ctx.toast({
            type: 'warning',
            title: `Symlink ${op}`,
            message: `Warning: You ${op.toLowerCase()} a symbolic link. The target file remains at its original location.`
          })
        } else {
          const opLabel = isMove ? 'moved' : 'copied'
          const replacedLabel = replaceExisting ? ' and replaced existing item' : ''
          this.ctx.toast({
            type: 'success',
            title: 'Success',
            message: `Item ${opLabel}${replacedLabel}`
          })
        }
      } else {
        this.ctx.toast({
          type: 'error',
          title: 'Error',
          message: formatPasteFailure(result.error)
        })
      }
    } catch (err) {
      const msg = this.ctx.formatFileOperationError(err, 'paste')
      this.ctx.toast({ type: 'error', title: 'Error', message: msg })
    }
  }
}

/* ========== Open Commands ========== */

/**
 * Open-as-source command – opens a text file in the source code tab (issue #74,
 * then every text type).
 *
 * A plain click opens a file in its preview when its type has one; this menu
 * item is the way to its source.
 * It routes through the injected {@link MenuContext.openAsSource} callback so
 * the command stays free of any dockview/store dependency and remains testable
 * via the same DI seam as every other command.
 */
export class OpenAsSourceCommand extends CommandBase {
  label = 'Open as source'
  icon = <FileCode size={14} strokeWidth={2} />
  iconName: MenuIconName = 'file-code'

  constructor(ctx: MenuContext, node: FileNodeFile) {
    super(ctx, node)
  }

  execute(): void {
    this.ctx.openAsSource?.((this.node as FileNodeFile).path)
  }
}

/**
 * Open-in-default-browser command – hands an `.html`/`.htm` file to the system
 * browser (issue #124, part 4). No confirmation: it acts at once, so no ellipsis.
 * Routes through {@link MenuContext.openInBrowser}, the same action the preview
 * toolbar calls, so both raise the same toasts; the promise is returned so the
 * menu can await it. Main confines the path – nothing here is a check.
 */
export class OpenInBrowserCommand extends CommandBase {
  label = 'Open in default browser'
  icon = <ExternalLink size={14} strokeWidth={2} />
  iconName: MenuIconName = 'external-link'

  execute(): Promise<void> | void {
    return this.ctx.openInBrowser?.(this.node.path)
  }
}

/* ========== Rename Commands ========== */

/**
 * Base class for rename commands
 * Handles rename dialog, validation, and execution
 */
abstract class RenameCommandBase<T extends FileNodeFile | FileNodeDirectory> extends CommandBase {
  icon = <Edit size={14} strokeWidth={2} />
  iconName: MenuIconName = 'square-pen'
  protected abstract itemType: 'file' | 'directory'

  protected getParentPath(fullPath: string): string {
    return getDirname(fullPath) || '/'
  }

  async execute(): Promise<void> {
    const node = this.node as T
    const parentPath = this.getParentPath(node.path)
    const existingNames = this.ctx.getSiblingNames(node.path, node.name)

    const newName = await this.ctx.dialogs.showRename({
      title: this.itemType === 'file' ? 'Rename File' : 'Rename Folder',
      message: '',
      currentName: node.name,
      itemPath: node.path,
      itemType: this.itemType,
      parentPath,
      existingNames
    })

    if (!newName) return

    try {
      await this.ctx.withWatcherPause(async () => {
        const rename = (): Promise<string> => this.ctx.api.rename({ oldPath: node.path, newName })
        await this.ctx.moveWithTabs(node.path, rename, (newPath) => newPath)
        await this.ctx.refreshProjectTree()
      })
      this.ctx.onGitRefresh?.()
      this.ctx.toast({
        type: 'success',
        title: 'Success',
        message: 'Item renamed successfully'
      })
    } catch (err) {
      const msg = this.ctx.formatFileOperationError(err, 'rename')
      this.ctx.toast({ type: 'error', title: 'Error', message: msg })
    }
  }
}

/**
 * Rename file command
 */
export class RenameFileCommand extends RenameCommandBase<FileNodeFile> {
  label = 'Rename'
  protected itemType = 'file' as const
}

/**
 * Rename directory command
 */
export class RenameDirectoryCommand extends RenameCommandBase<FileNodeDirectory> {
  label = 'Rename'
  protected itemType = 'directory' as const
}

/* ========== Create Commands ========== */

/**
 * New file command - creates a new file in directory
 */
export class NewFileInDirectoryCommand extends CommandBase {
  label = 'New File'
  icon = <FilePlus size={14} strokeWidth={2} />
  iconName: MenuIconName = 'file-plus'

  /** @param onCreated - Gets the new file's path once the tree shows it; the toolbar opens it */
  constructor(ctx: MenuContext, node: FileNodeDirectory, private readonly onCreated?: (filePath: string) => void) {
    super(ctx, node)
  }

  async execute(): Promise<void> {
    const parentPath = (this.node as FileNodeDirectory).path
    const relative = shownFolder(parentPath, this.ctx.projectPath)

    const name = await this.ctx.dialogs.showNewFile({
      title: 'Create New File',
      message: '',
      parentPath: relative,
      inputPlaceholder: 'notes.md'
    })

    if (!name) return

    try {
      const filePath = await this.ctx.withWatcherPause(async () => {
        const created = await this.ctx.api.createFile({ dirPath: parentPath, name })
        await this.ctx.refreshProjectTree()
        return created
      })
      this.onCreated?.(filePath)
      this.ctx.onGitRefresh?.()
    } catch (err) {
      const msg = this.ctx.formatFileOperationError(err, 'create')
      this.ctx.toast({ type: 'error', title: 'Error', message: msg })
    }
  }
}

/**
 * New folder command - creates a new folder in directory
 */
export class NewFolderInDirectoryCommand extends CommandBase {
  label = 'New Folder'
  icon = <FolderPlus size={14} strokeWidth={2} />
  iconName: MenuIconName = 'folder-plus'

  constructor(ctx: MenuContext, node: FileNodeDirectory) {
    super(ctx, node)
  }

  async execute(): Promise<void> {
    const parentPath = (this.node as FileNodeDirectory).path
    const relative = shownFolder(parentPath, this.ctx.projectPath)

    const name = await this.ctx.dialogs.showNewFolder({
      title: 'Create New Folder',
      message: '',
      parentPath: relative,
      inputPlaceholder: 'docs'
    })

    if (!name) return

    try {
      await this.ctx.withWatcherPause(async () => {
        await this.ctx.api.createFolder({ dirPath: parentPath, name })
        await this.ctx.refreshProjectTree()
      })
      this.ctx.onGitRefresh?.()
    } catch (err) {
      const msg = this.ctx.formatFileOperationError(err, 'create')
      this.ctx.toast({ type: 'error', title: 'Error', message: msg })
    }
  }
}

/* ========== Import Commands ========== */

/**
 * Import command - imports a file (PDF, text, or other supported formats)
 * Uses the useImport hook indirectly via passed callback
 */
export class ImportCommand extends CommandBase {
  label = 'Import...'
  icon = <FileInput size={14} strokeWidth={2} />
  iconName: MenuIconName = 'file-input'

  private importFile: () => Promise<string | null>

  constructor(ctx: MenuContext, node: FileNodeDirectory, importFile: () => Promise<string | null>) {
    super(ctx, node)
    this.importFile = importFile
  }

  async execute(): Promise<void> {
    const result = await this.importFile()
    // Refresh git status if import was successful (result contains the output path)
    if (result) {
      this.ctx.onGitRefresh?.()
    }
  }
}

/**
 * @deprecated Use ImportCommand instead
 */
export const ImportPdfCommand = ImportCommand

/* ========== Utility ========== */

/**
 * Reveal a file or folder in the native OS file manager (Finder / Explorer).
 * Works for both file and directory nodes (and the project root node).
 */
export class RevealInFileManagerCommand extends CommandBase {
  label = isMacOS()
    ? 'Reveal in Finder'
    : isWindows()
      ? 'Reveal in Explorer'
      : 'Reveal in File Manager'
  icon = <FolderOpen size={14} strokeWidth={2} />
  iconName: MenuIconName = 'folder-open'

  async execute(): Promise<void> {
    const error = await this.ctx.api.revealInFileManager({ filePath: this.node.path })
    if (error) {
      this.ctx.toast({ type: 'error', title: 'Reveal failed', message: error })
    }
  }
}

/**
 * Creates a separator menu item
 */
export const separatorItem = (): IMenuItem => ({
  label: '',
  separator: true,
  execute: () => {}
})
