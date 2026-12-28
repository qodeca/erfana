// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Shared Types for SourceCodePanel
 *
 * Contains type definitions used across multiple hooks and components
 * within the SourceCodePanel module.
 *
 * @module fileTab/types
 */

/**
 * Represents a file currently open in the editor.
 */
export interface EditorFile {
  /** Absolute path to the file */
  path: string
  /** Current content of the file in the editor */
  content: string
  /** Whether the file has unsaved modifications */
  modified: boolean
}
