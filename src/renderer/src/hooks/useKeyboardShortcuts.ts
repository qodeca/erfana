// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Keyboard Shortcuts Hook
 *
 * Manages global keyboard shortcuts for the markdown editor panel.
 * Handles Cmd/Ctrl+S (save) and Cmd/Ctrl+W (close tab with confirmation).
 *
 * The listener is registered on `window`, and dockview keeps EVERY opened
 * editor panel mounted — so without a gate, one keypress is handled once per
 * open tab. That is not theoretical: ⌘W used to close every tab at once, and
 * ⌘S wrote every open buffer to disk. `enabled` is how a panel says "this
 * keystroke is mine"; callers pass their dockview active state.
 *
 * @module useKeyboardShortcuts
 */

import { useEffect } from 'react'
import { closeUnsavedTab, type CloseUnsavedTabRequest } from '../utils/closeUnsavedTab'
import { isMacOS } from '../utils/platform'
import { useLatestRef } from './useLatestRef'

/**
 * Configuration for confirmation dialog.
 * Subset of ConfirmDialogConfig from Dialog framework.
 */
export interface ConfirmOptions {
  /** Dialog title */
  title: string
  /** Dialog message */
  message: string
  /** Label for confirm button */
  confirmLabel?: string
  /** Apply danger styling */
  danger?: boolean
}

/**
 * Configuration options for useKeyboardShortcuts hook.
 */
export interface UseKeyboardShortcutsOptions {
  /** The tab's dockview panel id */
  panelId: string
  /** Callback to save the current file */
  onSave: () => void
  /** Callback to close the current tab/panel */
  onClose: () => void
  /**
   * Whether the file has unsaved changes. Pass a function to read it at
   * keypress time: a render-time boolean can trail the edit by a frame, and a
   * ⌘W landing in that gap closed a dirty tab with no warning.
   */
  isModified: boolean | (() => boolean)
  /** Function to show confirmation dialog, returns true if confirmed */
  showConfirm: (options: ConfirmOptions) => Promise<boolean>
  /** The question with Save, Don't save and Cancel; without it `showConfirm` asks */
  showUnsavedChanges?: CloseUnsavedTabRequest['showUnsavedChanges']
  /** Current file name (for dialog message) */
  fileName: string | null
  /**
   * Whether this instance should handle keystrokes at all.
   *
   * Every mounted panel shares one `window` keydown stream, so exactly one of
   * them may act on a given press — pass the panel's dockview active state.
   * Defaults to `true` so a single-instance caller needs no extra wiring.
   */
  enabled?: boolean
}

/**
 * Hook for handling editor keyboard shortcuts.
 *
 * Intercepts Cmd/Ctrl+S for save and Cmd/Ctrl+W for close tab.
 * Close tab shows confirmation dialog if there are unsaved changes.
 *
 * @param options - Configuration including callbacks and state
 *
 * @example Basic usage in editor panel
 * ```tsx
 * function SourceCodePanel() {
 *   const { showConfirm } = useDialog()
 *   const [currentFile, setCurrentFile] = useState<EditorFile | null>(null)
 *
 *   const handleSave = useCallback(() => {
 *     // Save logic here
 *   }, [currentFile])
 *
 *   const handleClose = useCallback(() => {
 *     props.api.close()
 *   }, [props.api])
 *
 *   useKeyboardShortcuts({
 *     onSave: handleSave,
 *     onClose: handleClose,
 *     isModified: currentFile?.modified ?? false,
 *     showConfirm,
 *     fileName: currentFile?.path ? getBasename(currentFile.path) : null
 *   })
 *
 *   return <Editor />
 * }
 * ```
 *
 * @example With manual save trigger
 * ```tsx
 * useKeyboardShortcuts({
 *   onSave: () => handleSave(false), // false = manual save
 *   onClose: () => panelApi.close(),
 *   isModified: file?.modified ?? false,
 *   showConfirm,
 *   fileName: extractFileName(file?.path)
 * })
 * ```
 */
export function useKeyboardShortcuts(options: UseKeyboardShortcutsOptions): void {
  // Use refs to access latest values without re-registering the listener
  // This prevents stale closure issues when options change
  const optionsRef = useLatestRef(options)

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent): Promise<void> => {
      // Only the active panel acts. Read through the ref so toggling this
      // never re-registers the listener (and never drops a keypress while it
      // is being swapped).
      if (optionsRef.current.enabled === false) return

      // Detect platform for correct modifier key
      const isMac = isMacOS()
      const modKey = isMac ? e.metaKey : e.ctrlKey

      // Cmd/Ctrl+S - Save
      if (modKey && e.key === 's' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        optionsRef.current.onSave()
      }

      // Cmd/Ctrl+W - Close tab
      if (modKey && e.key === 'w' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        // The next tab becomes active at once, and its own listener must not take the same press.
        e.stopImmediatePropagation()

        const currentOptions = optionsRef.current

        const isModified =
          typeof currentOptions.isModified === 'function'
            ? currentOptions.isModified()
            : currentOptions.isModified

        await closeUnsavedTab({
          panelId: currentOptions.panelId,
          isUnsaved: isModified,
          fileName: currentOptions.fileName || 'Untitled',
          showConfirm: currentOptions.showConfirm,
          showUnsavedChanges: currentOptions.showUnsavedChanges,
          close: currentOptions.onClose
        })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [optionsRef]) // optionsRef is stable: registers once, reads the latest options
}
