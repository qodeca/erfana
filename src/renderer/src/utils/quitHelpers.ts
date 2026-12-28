// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Quit Confirmation Helper Functions
 *
 * What keeps a quit from going ahead at once, and the question about a busy
 * terminal.
 *
 * @see Issue #64 - quit confirmation feature
 */

import { checkHasDirtyEditors, checkTerminalBusy } from '../components/ProjectTree/switchHelpers'
import { TERMINAL } from '../components/ProjectTree/constants'

/**
 * State indicating whether quit should be blocked
 */
export interface QuitBlockedState {
  /** Whether there are unsaved changes in editors */
  hasDirtyEditors: boolean
  /** Whether terminal has recent activity */
  hasTerminalActivity: boolean
  /** Whether quit should be blocked (either condition true) */
  isBlocked: boolean
}

/**
 * Check if quit should be blocked due to unsaved changes or terminal activity
 *
 * @returns State object indicating what is blocking quit
 */
export async function checkQuitBlocked(): Promise<QuitBlockedState> {
  const hasDirtyEditors = await checkHasDirtyEditors()
  const hasTerminalActivity = await checkTerminalBusy(TERMINAL.RECENT_ACTIVITY_WINDOW)

  return {
    hasDirtyEditors,
    hasTerminalActivity,
    isBlocked: hasDirtyEditors || hasTerminalActivity
  }
}

/** The question when the terminal is busy. Unsaved tabs have their own (`quitUnsavedTabs.ts`). */
export const BUSY_TERMINAL_QUESTION = {
  title: 'Active terminal session',
  message: 'Terminal shows recent activity. Stop it and quit?'
} as const
