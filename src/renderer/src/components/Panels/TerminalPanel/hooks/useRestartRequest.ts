// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { Terminal } from '@xterm/xterm'
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { ConfirmDialogConfig } from '../../../Dialog/types'
import { useTerminalStore } from '../../../../stores/useTerminalStore'
import { buildRestartConfirm, getRestartRisk } from '../restartGuard'
import { hasShellEnded } from '../shellEnded'

interface RestartRequestOptions {
  readonly terminalIdRef: RefObject<string | null>
  /** Tells whether the shell ended by itself: a restart then ends nothing, so there is nothing to ask. */
  readonly xtermRef: RefObject<Terminal | null>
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
 * show it. A terminal replaced during the look is left alone; one whose shell
 * ended during the look is restarted.
 */
export function useRestartRequest({ terminalIdRef, xtermRef, showConfirm, restart }: RestartRequestOptions): () => Promise<void> {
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
      const terminalId = terminalIdRef.current
      const risk = hasShellEnded(xtermRef.current) ? null : await getRestartRisk(terminalId)
      setChecking(false)
      if (terminalId !== null && terminalIdRef.current !== terminalId) return
      if (risk !== null && showConfirm && !hasShellEnded(xtermRef.current)) {
        const confirmed = await showConfirm(buildRestartConfirm(risk))
        if (!confirmed) return
      }
      await restart()
    } finally {
      setChecking(false)
      inProgressRef.current = false
    }
  }, [terminalIdRef, xtermRef, showConfirm, restart, setChecking])
}
