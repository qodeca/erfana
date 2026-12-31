// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useCallback, useEffect, useRef } from 'react'
import type { ConfirmDialogConfig } from '../../../Dialog/types'
import { useTerminalStore } from '../../../../stores/useTerminalStore'
import { buildRestartConfirm, getRestartRisk } from '../restartGuard'

interface RestartRequestOptions {
  /** The terminal to ask about, or null when a restart ends nothing (its shell has ended). */
  readonly getTerminalId: () => string | null
  /** Absent without a DialogProvider. */
  readonly showConfirm: ((config: Omit<ConfirmDialogConfig, 'id'>) => Promise<boolean>) | undefined
  readonly restart: () => Promise<void>
}

/**
 * User-facing restart: asks first when the terminal looks busy, because a
 * restart kills whatever runs in it – including a coding agent mid-task
 * (lens review [25]). Every user entry point (toolbar button, ChatBubble via
 * the portal controls) goes through here, never straight to `restart`.
 *
 * Without a DialogProvider (isolated component renders only – the app always
 * mounts one) there is no way to ask, and the restart proceeds as before.
 *
 * The look for a running program takes up to 3 s on Windows (#382). Meanwhile
 * the terminal store's `isCheckingRestart` is true, and both restart buttons
 * show it. A terminal replaced during the look is left alone.
 */
export function useRestartRequest({ getTerminalId, showConfirm, restart }: RestartRequestOptions): () => Promise<void> {
  const inProgressRef = useRef(false)
  const setChecking = useTerminalStore((state) => state.setCheckingRestart)
  useEffect(() => () => setChecking(false), [setChecking])

  return useCallback(async () => {
    // One restart at a time. A second request while the first is still checking,
    // asking or tearing down (a double click, the ChatBubble button) would
    // otherwise stack a second prompt or kill the freshly created session.
    if (inProgressRef.current) return
    inProgressRef.current = true
    try {
      setChecking(true)
      const terminalId = getTerminalId()
      const risk = terminalId === null ? null : await getRestartRisk(terminalId)
      setChecking(false)
      if (terminalId !== null && getTerminalId() !== terminalId) return
      if (risk !== null && showConfirm) {
        const confirmed = await showConfirm(buildRestartConfirm(risk))
        if (!confirmed) return
      }
      await restart()
    } finally {
      setChecking(false)
      inProgressRef.current = false
    }
  }, [getTerminalId, showConfirm, restart, setChecking])
}
