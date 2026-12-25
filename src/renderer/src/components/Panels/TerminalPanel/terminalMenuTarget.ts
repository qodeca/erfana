// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { Terminal } from '@xterm/xterm'
import { terminalHover, type HoveredLink } from '../../../services/terminalHover'
import { readAppSelection } from './appSelection'

/** What the terminal's right-click menu was opened on. */
export interface TerminalMenuTarget {
  readonly link: HoveredLink | null
  /** The text the running program shows as selected, when it owns the mouse */
  readonly appSelection: string | null
}

/** What a right-click in `xterm` is on now. */
export function terminalMenuTarget(xterm: Terminal): TerminalMenuTarget {
  return { link: terminalHover.current, appSelection: readAppSelection(xterm) }
}
