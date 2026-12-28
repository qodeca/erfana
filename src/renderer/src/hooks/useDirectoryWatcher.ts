// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * useDirectoryWatcher Hook
 *
 * Manages directory watching lifecycle for file system auto-refresh.
 * Extracted from ProjectTree to follow Single Responsibility Principle.
 *
 * Responsibilities:
 * - Start/stop directory watching
 * - Listen for directory change events
 * - Listen for project deletion events
 * - Listen for watcher error events
 * - Cleanup on unmount or project change
 *
 * Uses ref pattern for callbacks to prevent watcher stop/start cycling.
 * The effect only re-runs when projectPath or initialLoadComplete change,
 * not when callback references change (which happens on every render).
 *
 * @param projectPath - Current project path to watch (null if no project open)
 * @param initialLoadComplete - Flag to prevent watching before initial load
 * @param isInternalOperationRef - Ref to check if change is from internal operation
 * @param onRefresh - Callback to refresh project tree on external changes
 * @param onError - Callback when project folder is deleted or errors occur
 */

import { useEffect, useRef } from 'react'
import {
  shouldStartWatcher,
  shouldHandleDirectoryChange,
  isStructuralDirectoryChange,
  getRefreshDelay,
  getMaxWait,
  createDirectoryChangeMessage,
  createWatcherErrorMessage,
  createDirectoryErrorMessage
} from './useDirectoryWatcher.logic'
import { DIRECTORY_WATCHER, TERMINAL } from '../components/ProjectTree/constants'
import { checkTerminalBusy } from '../components/ProjectTree/switchHelpers'
import { logger } from '../utils/logger'
import { getTreeReadMs, resetTreeReadTiming } from '../utils/treeReadTiming'
import { directoryWatchGateway } from '../services/directoryWatchGateway'
import { useLatestRef } from './useLatestRef'
import { useProjectStore } from '../stores/useProjectStore'
import { showGlobalToast } from '../components/Toast/toastService'

interface UseDirectoryWatcherOptions {
  projectPath: string | null
  initialLoadComplete: boolean
  isInternalOperationRef: React.MutableRefObject<boolean>
  onRefresh: () => void
  onProjectDeleted: () => void
  onError: (error: string) => void
}

/** What a toast says when the project folder is gone; what to do next follows the message. */
export const PROJECT_FOLDER_GONE = {
  title: 'Project folder not found',
  message: 'It was moved, renamed or deleted, or its drive is not connected.'
} as const

/** Why the project stays open without its folder, and what to do; `null` when nothing would be lost. */
function reasonToStayOpen(hasUnsavedText: boolean, terminalBusy: boolean): string | null {
  if (hasUnsavedText && terminalBusy) {
    return 'Your unsaved changes are still in the editor, and a command still runs in the terminal: copy the changes, wait for the command or stop it, then close the project.'
  }
  if (hasUnsavedText) {
    return 'Your unsaved changes are still in the editor: copy them, then close the project.'
  }
  if (terminalBusy) {
    return 'A command still runs in the terminal: wait for it or stop it, then close the project.'
  }
  return null
}

export function useDirectoryWatcher({
  projectPath,
  initialLoadComplete,
  isInternalOperationRef,
  onRefresh,
  onProjectDeleted,
  onError
}: UseDirectoryWatcherOptions): void {
  // Store callbacks in refs to avoid effect re-runs on reference changes.
  // This prevents Chokidar watcher stop/start cycling on every render.
  // The refs are kept current after each commit, never during render.
  const onRefreshRef = useLatestRef(onRefresh)
  const onProjectDeletedRef = useLatestRef(onProjectDeleted)
  const onErrorRef = useLatestRef(onError)

  // Debounce timer for refresh callbacks – consumer-side throttle for
  // bursts of 'directory-watch:changed' broadcasts (multi-file edits, save
  // storms, formatters). Mirrors the useGitStatus.debouncedRefresh pattern,
  // plus a max wait so a steady stream still refreshes: about once a second,
  // or every two read-lengths (at most 10 s) on a project whose read is slow.
  const refreshTimerRef = useRef<NodeJS.Timeout | null>(null)
  const burstStartedAtRef = useRef(0)

  useEffect(() => {
    // Guard: Should we start the watcher?
    if (!shouldStartWatcher(projectPath, initialLoadComplete)) {
      return
    }

    // A new project: its reads have not been timed yet
    resetTreeReadTiming()

    // Start watching the project directory
    directoryWatchGateway.start(projectPath as string).catch((err) => {
      logger.error(createWatcherErrorMessage(), err instanceof Error ? err : undefined)
    })

    // Listen for directory changes – debounce the refresh so a burst of
    // broadcasts (one editor save + one external tool write + one git op,
    // or N files rewritten by a formatter) collapses to a single tree
    // re-list. Without this, every broadcast triggered a recursive IPC
    // walk of the project directory. A content-only batch (`structural:
    // false`) leaves names and folders as they were: useGitStatus refreshes
    // the badges for it, the tree is not re-read.
    const unsubscribeChanged = directoryWatchGateway.onDirectoryChanged((data) => {
      // Only refresh if not during our own internal operations – a catch-up
      // refresh (changes dropped during a pause, #210) always goes through
      if (!shouldHandleDirectoryChange(isInternalOperationRef.current, data.catchUp === true)) {
        logger.debug('[RENDERER] Directory change skipped (internal operation)')
        return
      }
      if (!isStructuralDirectoryChange(data)) {
        logger.debug('[RENDERER] Content-only directory change – tree not re-read')
        return
      }
      logger.info(createDirectoryChangeMessage(data.eventCount))
      const now = Date.now()
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current)
      } else {
        burstStartedAtRef.current = now
      }
      const delay = getRefreshDelay(
        burstStartedAtRef.current,
        now,
        DIRECTORY_WATCHER.DEBOUNCE_DELAY,
        getMaxWait(DIRECTORY_WATCHER.MAX_WAIT, getTreeReadMs(), DIRECTORY_WATCHER.MAX_WAIT_CEILING)
      )
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null
        onRefreshRef.current()
      }, delay)
    })

    // Set by the cleanup: an answer that comes later is about another project
    let stopped = false

    // Listen for project deletion
    const unsubscribeDeleted = directoryWatchGateway.onProjectDeleted(async () => {
      // Closing the project drops its tabs and ends its terminals. Text that is
      // not saved has no folder to go to, and a command may still be at work:
      // keep the project open then. Close project asks before it discards anything.
      const terminalBusy = await checkTerminalBusy(TERMINAL.RECENT_ACTIVITY_WINDOW)
      if (stopped) return
      const reason = reasonToStayOpen(useProjectStore.getState().hasDirtyEditors(), terminalBusy)
      if (reason !== null) {
        showGlobalToast({
          type: 'error',
          title: PROJECT_FOLDER_GONE.title,
          message: `${PROJECT_FOLDER_GONE.message} ${reason}`,
          duration: 0
        })
        return
      }
      onProjectDeletedRef.current()
    })

    // Listen for errors
    const unsubscribeError = directoryWatchGateway.onDirectoryError((data) => {
      logger.error(createDirectoryErrorMessage(), undefined, { error: data.error })
      onErrorRef.current(data.error)
    })

    // Cleanup on unmount or when project changes
    return () => {
      stopped = true
      directoryWatchGateway.stop(projectPath as string)
      unsubscribeChanged()
      unsubscribeDeleted()
      unsubscribeError()
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
    }
  }, [projectPath, initialLoadComplete, isInternalOperationRef, onRefreshRef, onProjectDeletedRef, onErrorRef])
}
