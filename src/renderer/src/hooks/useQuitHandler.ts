// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Quit Confirmation Handler Hook
 *
 * Subscribes to quit requests from main process and handles
 * confirmation dialogs for unsaved changes or active terminal.
 *
 * Tells main while it listens: main quits without a question when nobody does.
 *
 * Must be used within DialogProvider.
 *
 * @see Issue #64 - quit confirmation feature
 */

import { useEffect, useCallback } from 'react'
import { useDialog } from '../components/Dialog/DialogContext'
import { showGlobalToast } from '../components/Toast/toastService'
import { BUSY_TERMINAL_QUESTION, checkQuitBlocked } from '../utils/quitHelpers'
import { askAboutUnsavedTabs, saveTabsBeforeQuit } from '../utils/quitUnsavedTabs'
import { logger } from '../utils/logger'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { quitGateway } from '../services/quitGateway'
import { useProjectStore } from '../stores/useProjectStore'
import { useLatestRef } from './useLatestRef'

/** Said when the questions themselves failed while there is unsaved text. */
const QUIT_FAILED_TOAST = {
  type: 'error',
  title: 'Erfana did not quit',
  message: 'Something went wrong, and you have unsaved changes. Save or close those tabs, then quit again.',
  duration: 8000
} as const

/**
 * Hook to handle quit confirmation from main process
 *
 * Listens for quit:requested events. One question covers all tabs with unsaved
 * changes (Save, Don't save, Cancel), and a busy terminal has its own. Only then
 * the tabs are saved; one that cannot be saved keeps the app open.
 */
export function useQuitHandler(): void {
  const { showConfirm, showUnsavedChanges } = useDialog()

  /** Asks what there is to ask, and saves; resolves with whether the app may quit. */
  const mayQuit = useCallback(async (): Promise<boolean> => {
    const state = await checkQuitBlocked()
    if (!state.isBlocked) {
      logger.info('Quit proceeding - no blockers')
      return true
    }

    logger.debug('Showing quit confirmation', { state })
    const toSave = await askAboutUnsavedTabs(showUnsavedChanges)
    if (toSave === null) return false

    if (state.hasTerminalActivity) {
      const confirmed = await showConfirm({
        ...BUSY_TERMINAL_QUESTION,
        confirmLabel: 'Quit',
        cancelLabel: 'Cancel',
        danger: true
      })
      if (!confirmed) return false
    }

    return saveTabsBeforeQuit(toSave)
  }, [showConfirm, showUnsavedChanges])

  const handleQuitRequest = useCallback(async () => {
    logger.debug('Quit requested, checking for blockers')

    // Autosave waits, or a question read for longer than its delay saves what "Don't save" gives up
    const releaseHold = editorSaveRegistry.holdAll()
    try {
      const proceed = await mayQuit()
      logger.info('Quit confirmation result', { proceed })
      quitGateway.sendQuitResponse(proceed)
    } catch (error) {
      logger.error('Error handling quit request', error instanceof Error ? error : undefined)
      // Nothing to lose: quit, so the user is not stuck. Unsaved text is worth staying open for
      const proceed = !useProjectStore.getState().hasDirtyEditors()
      quitGateway.sendQuitResponse(proceed)
      if (!proceed) showGlobalToast(QUIT_FAILED_TOAST)
    } finally {
      releaseHold()
    }
  }, [mayQuit])

  // Subscribed once: a re-subscription would tell main that nobody listens, which cancels an open question
  const handleQuitRequestRef = useLatestRef(handleQuitRequest)
  useEffect(() => {
    const unsubscribe = quitGateway.onQuitRequested(() => {
      void handleQuitRequestRef.current()
    })
    quitGateway.setQuitListening(true)

    return () => {
      quitGateway.setQuitListening(false)
      unsubscribe()
    }
  }, [handleQuitRequestRef])
}
