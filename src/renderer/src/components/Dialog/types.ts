// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Type definitions for unified dialog framework
 *
 * This module provides type-safe definitions for all dialog types in the application.
 * All dialogs use a Promise-based API accessible via the useDialog() hook.
 */

import type { ContextPicture } from './ContextBox'
import type { PromptSendAnswer } from '../../services/prompts/promptSendAnswer'

/** Dialog type discriminator */
export type DialogType = 'confirm' | 'prompt' | 'alert' | 'custom' | 'rename' | 'newFile' | 'newFolder' | 'dropMode' | 'conflict' | 'unsavedChanges'

/**
 * Mode for handling dropped external files
 * - move: Move files from source location to target
 * - copy: Copy files to target, keeping originals
 * - import: Import files with additional processing (future)
 */
export type DropMode = 'move' | 'copy' | 'import'

/**
 * Configuration for drop mode selection dialog
 * Shown when external files are dropped onto the project tree
 */
export interface DropModeDialogConfig {
  /** Unique identifier (auto-generated if not provided) */
  id?: string
  /** Number of files being dropped */
  fileCount: number
  /** For single file, display the filename */
  fileName?: string
  /** Whether to show the Import option (default: true). Set to false when no dropped files are importable. */
  showImport?: boolean
}

/**
 * Result from drop mode dialog
 */
export interface DropModeDialogResult {
  /** Selected mode for handling the dropped files */
  mode: DropMode
}

/**
 * Configuration for file conflict resolution dialog
 * Shown when a file with the same name already exists at the target
 */
export interface ConflictDialogConfig {
  /** Unique identifier (auto-generated if not provided) */
  id?: string
  /** Name of the conflicting file */
  fileName: string
  /** Full path to the target location */
  targetPath: string
}

/**
 * Result from conflict resolution dialog
 */
export interface ConflictDialogResult {
  /** How to resolve the conflict */
  resolution: 'replace' | 'keepBoth'
}

/**
 * Configuration for the unsaved-changes prompt (issue #124, part 3 §3.6).
 *
 * Shown when showing a page in a preview tab would close another tab that has
 * unsaved edits to that page, and when the user closes tabs with unsaved edits
 * or quits with them.
 */
export interface UnsavedChangesDialogConfig {
  /** Unique identifier (auto-generated if not provided) */
  id?: string
  /** File name of the page, shown in the title and body (e.g. `pricing.html`); for several files `3 files` */
  fileName: string
  /** Every file the question is about. With more than one, the body names them instead of `fileName`. */
  fileNames?: readonly string[]
  /** Files of `fileNames` that changed on disk, so Save cannot write them. For the `save` variant with several files. */
  changedOnDisk?: readonly string[]
  /**
   * `save` offers Save / Don't save / Cancel. `conflict` is for a tab whose
   * file changed on disk: Save would overwrite the newer file, so only
   * "Discard my changes" and Cancel are offered.
   */
  variant: 'save' | 'conflict'
  /**
   * The tab the answer closes, for the body text: `other` (the default) is
   * another tab showing the page, `this` is the tab the user is closing.
   */
  closes?: 'this' | 'other'
}

/**
 * Answer from the unsaved-changes prompt. `discard` is both "Don't save" and
 * "Discard my changes"; Escape, a dismissal and a provider unmount are `cancel`.
 */
export type UnsavedChangesDialogResult = 'save' | 'discard' | 'cancel'

/**
 * Base configuration shared by all dialog types
 */
export interface BaseDialogConfig {
  /** Unique identifier (auto-generated if not provided) */
  id?: string
  /** Dialog title displayed in header */
  title: string
  /** Main message/content text */
  message: string
  /** Apply danger/destructive styling (red buttons) */
  danger?: boolean
}

/**
 * Confirm dialog configuration
 * Used for yes/no decisions and destructive actions
 */
export interface ConfirmDialogConfig extends BaseDialogConfig {
  /** Label for confirm button (default: "Confirm") */
  confirmLabel?: string
  /** Label for cancel button (default: "Cancel") */
  cancelLabel?: string
  /**
   * Opt-in click guard: the confirm button ignores clicks (and shows as
   * `aria-disabled`) for this many ms after the dialog opens, so a double-click
   * on the button that opened it cannot answer it. For a question that follows
   * another one in the same place, e.g. "Delete permanently?" (#486).
   */
  confirmArmDelayMs?: number
  /** Optional callback when confirmed (deprecated: use Promise return value instead) */
  onConfirm?: () => void | Promise<void>
  /** Optional callback when cancelled (deprecated: use Promise return value instead) */
  onCancel?: () => void
}

/**
 * Dropdown option for prompt dialogs with selection
 */
export interface DropdownOption {
  /** Internal value used in template variables */
  value: string
  /** Display label shown to user */
  label: string
}

/**
 * Prompt dialog configuration (replaces UserInputDialog)
 * Used for collecting text input from users
 */
export interface PromptDialogConfig extends BaseDialogConfig {
  /** Selected text to display in preview section */
  selectedText?: string
  /** Label for input field (default: "Your input:") */
  inputLabel?: string
  /** Placeholder text for input */
  inputPlaceholder?: string
  /** Pre-filled default value */
  defaultValue?: string
  /** Maximum character length (default: TEXT_INPUT_LIMITS.MAX_LENGTH = 4000, the one prompt and comment limit) */
  maxLength?: number
  /** Minimum character length (default: TEXT_INPUT_LIMITS.MIN_LENGTH = 3) */
  minLength?: number
  /** Custom validation function. Return true or error message string. */
  validation?: (value: string) => boolean | string
  /** Optional callback when submitted (deprecated: use Promise return value instead) */
  onSubmit?: (value: string) => void | Promise<void>
  /** Optional callback when cancelled (deprecated: use Promise return value instead) */
  onCancel?: () => void
  /** Dropdown options for selection (if provided, renders dropdown before textarea) */
  dropdownOptions?: DropdownOption[]
  /** Default selected dropdown value */
  defaultDropdownValue?: string
  /** Label for dropdown field */
  dropdownLabel?: string
  /** Make textarea optional when dropdown is present (allows empty text submission) */
  textareaOptional?: boolean
  /**
   * The title's icon: the action's menu icon by its registry name, in the
   * Dialog card's grey (#530). Default: `message-square`.
   */
  icon?: string
  /** The context box under the title: what was selected and, for a prompt, where Send goes (#530). */
  context?: PromptDialogContext
  /** The primary button's words. Default "Submit". */
  submitLabel?: string
  /** The footer hint ("⌘Enter to send · Esc to close"); default: the platform's submit key. */
  hint?: string
  /**
   * The inline error of a blank submit. With it the primary button stays
   * pressable on a blank field, and a blank submit shows this error.
   */
  emptyError?: string
  /** The helper line under the field ("Saves into README.md."). */
  helper?: string
  /**
   * The prompt draft's key (`usePromptDraftStore`, `{tab}|{target}|{action}`):
   * the dialog opens on the kept text and keeps every edit; a send clears it.
   */
  draftKey?: string
  /**
   * The send, run by the dialog itself (#530 slice 6): see {@link PromptSendAnswer}.
   * While it runs, a further submit does nothing. Without it the dialog closes
   * on submit and the caller sends.
   */
  send?: (value: string) => Promise<PromptSendAnswer>
}

/** The data of a prompt dialog's context box. */
export interface PromptDialogContext {
  /** A picture of the selection; none for the editor. */
  readonly picture?: ContextPicture | null
  /** What was selected. */
  readonly name: string
  /** Where it is. */
  readonly place?: string
  /** A prompt: the box names the terminal Send goes to (or warns before a send to a bare shell). */
  readonly sendsToTerminal?: boolean
}

/**
 * Alert dialog configuration
 * Used for simple notifications with single OK button
 */
export interface AlertDialogConfig extends BaseDialogConfig {
  /** Label for OK button (default: "OK") */
  confirmLabel?: string
  /** Optional callback when closed (deprecated: use Promise return value instead) */
  onConfirm?: () => void | Promise<void>
}

/**
 * Rename dialog configuration
 * Used for renaming files and folders with context and validation
 */
export interface RenameDialogConfig extends BaseDialogConfig {
  /** Current item name (file or folder) */
  currentName: string
  /** Full path to the item being renamed */
  itemPath: string
  /** Type of item (file or directory) */
  itemType: 'file' | 'directory'
  /** Parent directory path for context */
  parentPath: string
  /** Existing sibling names to check for duplicates */
  existingNames?: string[]
  /**
   * Asks whether the name is taken, before the dialog closes. A taken name is an
   * inline error and the typed name stays; a check that fails lets the name through.
   */
  isNameTaken?: (name: string) => Promise<boolean>
}

/**
 * New File dialog configuration
 * Used for creating new files with path context and validation
 */
export interface NewFileDialogConfig extends BaseDialogConfig {
  /** Parent directory path where file will be created */
  parentPath: string
  /** Placeholder for file name input */
  inputPlaceholder?: string
  /** Existing sibling names to check for duplicates */
  existingNames?: string[]
  /**
   * Asks whether the name is taken, before the dialog closes. A taken name is an
   * inline error and the typed name stays; a check that fails lets the name through.
   */
  isNameTaken?: (name: string) => Promise<boolean>
}

/**
 * New Folder dialog configuration
 * Used for creating new folders with path context and validation
 */
export interface NewFolderDialogConfig extends BaseDialogConfig {
  /** Parent directory path where folder will be created */
  parentPath: string
  /** Placeholder for folder name input */
  inputPlaceholder?: string
  /** Existing sibling names to check for duplicates */
  existingNames?: string[]
  /**
   * Asks whether the name is taken, before the dialog closes. A taken name is an
   * inline error and the typed name stays; a check that fails lets the name through.
   */
  isNameTaken?: (name: string) => Promise<boolean>
}

// Custom dialog configuration for advanced use cases
// WARNING: CustomDialog accepts arbitrary React content. Be cautious when rendering user-generated content.
// React sanitizes JSX by default, but if you use dangerouslySetInnerHTML or render raw HTML elsewhere,
// ensure proper sanitization to prevent XSS attacks.
export interface CustomDialogConfig extends BaseDialogConfig {
  content: React.ReactNode
  actions?: React.ReactNode
  onClose?: () => void
}

// Union type for all dialog configurations
export type DialogConfig =
  | ConfirmDialogConfig
  | PromptDialogConfig
  | AlertDialogConfig
  | CustomDialogConfig
  | RenameDialogConfig
  | NewFileDialogConfig
  | NewFolderDialogConfig
  | DropModeDialogConfig
  | ConflictDialogConfig
  | UnsavedChangesDialogConfig

// Internal dialog state (used by DialogContext)
// Uses unknown for resolve/reject to support all dialog types (contravariance)
export interface Dialog {
  id: string
  type: DialogType
  config: DialogConfig
  zIndex: number
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

// Validation result type
export type ValidationResult = boolean | string

// Dialog context type
export interface DialogContextType {
  dialogs: Dialog[]
  showConfirm: (config: Omit<ConfirmDialogConfig, 'id'>) => Promise<boolean>
  showPrompt: (config: Omit<PromptDialogConfig, 'id'>) => Promise<string | null>
  showAlert: (config: Omit<AlertDialogConfig, 'id'>) => Promise<void>
  showCustom: (config: Omit<CustomDialogConfig, 'id'>) => Promise<void>
  showRename: (config: Omit<RenameDialogConfig, 'id'>) => Promise<string | null>
  showNewFile: (config: Omit<NewFileDialogConfig, 'id'>) => Promise<string | null>
  showNewFolder: (config: Omit<NewFolderDialogConfig, 'id'>) => Promise<string | null>
  showDropMode: (config: Omit<DropModeDialogConfig, 'id'>) => Promise<DropModeDialogResult | null>
  showConflict: (config: Omit<ConflictDialogConfig, 'id'>) => Promise<ConflictDialogResult | null>
  /**
   * Ask what to do with another tab's unsaved edits. Never rejects: Escape, a
   * dismissal and the provider unmounting all resolve `'cancel'`.
   */
  showUnsavedChanges: (
    config: Omit<UnsavedChangesDialogConfig, 'id'>
  ) => Promise<UnsavedChangesDialogResult>
  closeDialog: (id: string) => void
  closeAll: () => void
}
