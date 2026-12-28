// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Context Menu Type Definitions
 *
 * Defines interfaces for the Context Menu Strategy Pattern implementation.
 * Supports Strategy + Command + Factory patterns for extensible, type-safe menu generation.
 *
 * Key Types:
 * - FileNode discriminated unions (file vs directory)
 * - IClipboard: Clipboard store operations
 * - Dialogs: Dialog functions for user input
 * - MenuContext: Dependency injection container for commands
 * - IMenuItem: Menu item with execute method
 * - IContextMenuStrategy: Strategy interface for menu generation
 * - IContextMenuFactory: Factory for selecting strategies
 */

import type { ReactNode } from 'react'
import type { MenuIconName } from '../../../../../shared/menuLayer/menuIconNames'
import type { FileNode as PreloadFileNode } from '../../../../../shared/ipc/file-schema'
import type { IProjectTreeApi } from '../../../interfaces/IProjectTreeApi'

/**
 * Discriminated FileNode unions for type safety
 */
export type FileNodeFile = PreloadFileNode & { type: 'file' }
export type FileNodeDirectory = PreloadFileNode & { type: 'directory' }
export type FileNode = FileNodeFile | FileNodeDirectory

/**
 * Clipboard store interface (abstraction of useClipboardStore)
 */
export interface IClipboard {
  itemPath: string | null
  itemName: string | null
  itemType: 'file' | 'directory' | null
  cut: (path: string, name: string, type: 'file' | 'directory') => void
  copy: (path: string, name: string, type: 'file' | 'directory') => void
  paste: (targetPath: string, replaceExisting?: boolean) => Promise<{
    success: boolean
    newPath?: string
    isSymlink?: boolean
    error?: string
  }>
  hasClipboard: () => boolean
  getOperation: () => 'cut' | 'copy' | null
}

/**
 * Dialog functions interface (from useDialog hook)
 */
export interface Dialogs {
  showConfirm: (opts: {
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    danger?: boolean
    confirmArmDelayMs?: number
  }) => Promise<boolean>
  showRename: (opts: {
    title: string
    message: string
    currentName: string
    itemPath: string
    itemType: 'file' | 'directory'
    parentPath: string
    existingNames: string[]
    /** Asked before the dialog closes; see `withNameCheck` */
    isNameTaken?: (name: string) => Promise<boolean>
  }) => Promise<string | null>
  showNewFile: (opts: {
    title: string
    message: string
    parentPath: string
    inputPlaceholder?: string
    /** Asked before the dialog closes; see `withNameCheck` */
    isNameTaken?: (name: string) => Promise<boolean>
  }) => Promise<string | null>
  showNewFolder: (opts: {
    title: string
    message: string
    parentPath: string
    inputPlaceholder?: string
    /** Asked before the dialog closes; see `withNameCheck` */
    isNameTaken?: (name: string) => Promise<boolean>
  }) => Promise<string | null>
}

/**
 * Toast notification function type
 */
export type ToastFn = (args: {
  type: 'success' | 'error' | 'info' | 'warning'
  title: string
  message: string
}) => void

/**
 * Menu context - dependency injection container for commands
 * Provides all services needed by command execution
 */
export interface MenuContext {
  projectPath: string | null
  clipboard: IClipboard
  dialogs: Dialogs
  toast: ToastFn
  api: IProjectTreeApi['file']
  withWatcherPause: <T>(op: () => Promise<T>) => Promise<T>
  refreshProjectTree: () => Promise<void>
  /** Callback to refresh git status after file operations */
  onGitRefresh?: () => void
  formatFileOperationError: (
    error: unknown,
    op: 'rename' | 'paste' | 'move' | 'delete' | 'create'
  ) => string
  /**
   * Runs a rename or a move so that the open tabs of the item follow it to its
   * new path (`moveWithOpenTabs`); `newPathOf` reads that path from the answer.
   */
  moveWithTabs: <T>(oldPath: string, move: () => Promise<T>, newPathOf: (answer: T) => string | undefined) => Promise<T>
  // For rename duplicate checking
  getSiblingNames: (nodePath: string, currentName: string) => string[]
  // For file import command
  importFile?: () => Promise<string | null>
  /**
   * Opens a file in the source code tab, not in its preview. Present only when
   * the tree can reach the editor-area dockview API; the "Open as source" menu
   * item is offered on text files only when this is wired.
   */
  openAsSource?: (filePath: string) => void
  /**
   * Opens an `.html`/`.htm` file in the default browser (issue #124, part 4) and
   * raises its own toasts; never rejects. The "Open in default browser" item is
   * offered only when this is wired, under its own gate.
   */
  openInBrowser?: (filePath: string) => void | Promise<void>
}

/**
 * Menu item with execute method (Command pattern)
 */
export interface IMenuItem {
  label: string
  icon?: ReactNode
  /** The icon's registry name, for the menu drawn in the menu layer over a live page (#530 slice 12) */
  iconName?: MenuIconName
  danger?: boolean
  separator?: boolean
  /** Shortcut hint shown beside the label, e.g. `⌘C` (#463) */
  shortcut?: string
  execute: () => void | Promise<void>
}

/**
 * Context menu strategy interface (Strategy pattern)
 * Each strategy builds menus for a specific node type
 */
export interface IContextMenuStrategy {
  supports(node: FileNode): boolean
  build(node: FileNode, ctx: MenuContext): IMenuItem[]
}

/**
 * Context menu factory interface (Factory pattern)
 * Selects appropriate strategy and builds menu
 */
export interface IContextMenuFactory {
  build(node: FileNode, ctx: MenuContext): IMenuItem[]
}
