// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Unified Dialog Framework - Main exports

export { DialogProvider, useDialog, useOptionalDialog } from './DialogContext'
export { DialogManager } from './DialogManager'
export { BaseDialog } from './BaseDialog'
export { ConfirmDialog } from './ConfirmDialog'
export { PromptDialog } from './PromptDialog'
export { PromptDialogBody } from './PromptDialogBody'
export { DialogField } from './DialogField'
export { ContextBox } from './ContextBox'
export { CONTEXT_BOX_TEST_ID } from './dialogTestIds'
export { AlertDialog } from './AlertDialog'
export { RenameDialog } from './RenameDialog'
export { NewFileDialog } from './NewFileDialog'
export { NewFolderDialog } from './NewFolderDialog'
export { DropModeDialog } from './DropModeDialog'
export { ConflictDialog } from './ConflictDialog'
export { UnsavedChangesDialog } from './UnsavedChangesDialog'
export { ScreenSelectDialog } from './ScreenSelectDialog'
export { WindowPickerDialog } from './WindowPickerDialog'
export { CameraDialog } from './CameraDialog'
export { ScreenPermissionDialog } from './ScreenPermissionDialog'
export { showGlobalDialog, subscribeGlobalDialogs } from './dialogService'
export type { PromptDialogResult } from './PromptDialog'
export type { PromptDialogBodyConfig, PromptDialogBodyProps } from './PromptDialogBody'
export type { DialogFieldProps } from './DialogField'
export type { ContextBoxProps, ContextPicture, ContextTarget } from './ContextBox'

// Re-export validation utilities for convenience
export { ValidationErrorCode } from '../../utils/fileValidation'
export type { ValidationResult } from '../../utils/fileValidation'

export type {
  DialogType,
  BaseDialogConfig,
  ConfirmDialogConfig,
  PromptDialogConfig,
  PromptDialogContext,
  AlertDialogConfig,
  CustomDialogConfig,
  RenameDialogConfig,
  NewFileDialogConfig,
  NewFolderDialogConfig,
  DropMode,
  DropModeDialogConfig,
  DropModeDialogResult,
  ConflictDialogConfig,
  ConflictDialogResult,
  UnsavedChangesDialogConfig,
  UnsavedChangesDialogResult,
  DialogConfig,
  Dialog,
  DialogContextType,
  DropdownOption
} from './types'
