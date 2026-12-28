// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Context Menu Strategies
 *
 * Strategy pattern implementation for node type-specific context menus.
 * Each strategy builds menus for a specific node type (file vs directory).
 *
 * Strategies:
 * - DirectoryContextMenuStrategy: Cut, Copy, Paste, New File, New Folder, Rename, Delete
 * - FileContextMenuStrategy: (text files: Open as source; HTML: Open in default browser), Cut, Copy, Paste (into the file's folder), Rename, Delete
 *
 * All strategies implement IContextMenuStrategy and use Command pattern for actions.
 */

import type { IContextMenuStrategy, IMenuItem, MenuContext, FileNode, FileNodeFile, FileNodeDirectory } from './types'
import { isTextFile } from '../../../utils/fileKinds'
import { isHtmlFile } from '../../../utils/fileUtils'
import {
  CutCommand,
  CopyCommand,
  PasteIntoDirectoryCommand,
  RenameFileCommand,
  RenameDirectoryCommand,
  NewFileInDirectoryCommand,
  NewFolderInDirectoryCommand,
  ImportCommand,
  OpenAsSourceCommand,
  OpenInBrowserCommand,
  RevealInFileManagerCommand,
  separatorItem
} from './commands'
import { PasteIntoParentFolderCommand } from './fileRowCommands'
import { DeleteDirectoryCommand, DeleteFileCommand } from './deleteCommands'

/**
 * Directory context menu strategy
 * Builds menus for directory nodes with full operation set
 */
export class DirectoryContextMenuStrategy implements IContextMenuStrategy {
  supports(node: FileNode): boolean {
    return node.type === 'directory'
  }

  build(node: FileNode, ctx: MenuContext): IMenuItem[] {
    const dirNode = node as FileNodeDirectory
    const items: IMenuItem[] = []

    // Clipboard operations
    items.push(new CutCommand(ctx, dirNode).toMenuItem())
    items.push(new CopyCommand(ctx, dirNode).toMenuItem())

    // Paste (only if clipboard has items)
    if (ctx.clipboard.hasClipboard()) {
      items.push(new PasteIntoDirectoryCommand(ctx, dirNode).toMenuItem())
    }

    items.push(separatorItem())

    // Create operations
    items.push(new NewFileInDirectoryCommand(ctx, dirNode).toMenuItem())
    items.push(new NewFolderInDirectoryCommand(ctx, dirNode).toMenuItem())
    items.push(new RenameDirectoryCommand(ctx, dirNode).toMenuItem())

    // Import operations (only if importFile is provided)
    if (ctx.importFile) {
      items.push(separatorItem())
      items.push(new ImportCommand(ctx, dirNode, ctx.importFile).toMenuItem())
    }

    items.push(separatorItem())

    // Delete operation
    items.push(new DeleteDirectoryCommand(ctx, dirNode).toMenuItem())

    // Reveal in OS file manager (last, below Delete)
    items.push(separatorItem())
    items.push(new RevealInFileManagerCommand(ctx, dirNode).toMenuItem())

    return items
  }
}

/**
 * File context menu strategy
 * Builds menus for file nodes with basic operations
 */
export class FileContextMenuStrategy implements IContextMenuStrategy {
  supports(node: FileNode): boolean {
    return node.type === 'file'
  }

  build(node: FileNode, ctx: MenuContext): IMenuItem[] {
    const fileNode = node as FileNodeFile
    const items: IMenuItem[] = []

    // The open group (UX spec #124 §2): 1. Open as source, 2. Open in default
    // browser. Each has its own gate, and the separator closes the group
    // whenever it holds at least one item.
    const openGroup: IMenuItem[] = []
    // Every text file: a type with a preview opens in it on a plain click, and
    // this is the way to its source. Placed first as the primary open action.
    if (ctx.openAsSource && isTextFile(fileNode.name)) openGroup.push(new OpenAsSourceCommand(ctx, fileNode).toMenuItem())
    // HTML only, whatever the preview would do with the file – HTML execution
    // off, gitignored, excluded folder (settled, design part 4 §4.2 RX1).
    if (ctx.openInBrowser && isHtmlFile(fileNode.name)) openGroup.push(new OpenInBrowserCommand(ctx, fileNode).toMenuItem())
    if (openGroup.length > 0) items.push(...openGroup, separatorItem())

    // Clipboard operations
    items.push(new CutCommand(ctx, fileNode).toMenuItem())
    items.push(new CopyCommand(ctx, fileNode).toMenuItem())

    // Paste into the file's folder (#463), only if the clipboard has an item
    if (ctx.clipboard.hasClipboard()) {
      items.push(new PasteIntoParentFolderCommand(ctx, fileNode).toMenuItem())
    }

    items.push(separatorItem())

    // Rename operation
    items.push(new RenameFileCommand(ctx, fileNode).toMenuItem())

    items.push(separatorItem())

    // Delete operation
    items.push(new DeleteFileCommand(ctx, fileNode).toMenuItem())

    // Reveal in OS file manager (last, below Delete)
    items.push(separatorItem())
    items.push(new RevealInFileManagerCommand(ctx, fileNode).toMenuItem())

    return items
  }
}
