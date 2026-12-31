// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { ReactNode } from 'react'
import { TEST_IDS } from '../../../constants/testids'
import { useTerminalStore } from '../../../stores/useTerminalStore'

interface ChatRestartButtonProps {
  readonly disabled: boolean
  readonly onRestart: () => void
  /** The icon. */
  readonly children: ReactNode
}

/** "Restart terminal" in the diagram view's chat header; busy while the restart looks for a running program (#382). */
export function ChatRestartButton({ disabled, onRestart, children }: ChatRestartButtonProps): React.JSX.Element {
  const checking = useTerminalStore((state) => state.isCheckingRestart)
  return (
    <button
      className={`chat-header-btn${checking ? ' chat-header-btn--loading' : ''}`}
      onClick={checking ? undefined : onRestart}
      disabled={disabled}
      title="Restart Terminal"
      aria-label={checking ? 'Checking terminal, please wait' : 'Restart terminal'}
      aria-busy={checking || undefined}
      aria-disabled={checking || undefined}
      data-testid={TEST_IDS.CHAT_BTN_RESTART}
    >
      {children}
    </button>
  )
}
