// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A terminal whose shell ended by itself (`exit`, a crash). Its panel keeps the
 * output until a restart, so it must say that nothing runs there any more, and
 * a restart of it has nothing left to ask about.
 */
import type { Terminal } from '@xterm/xterm'

/** On a line of its own, dimmed, with the cursor hidden. */
const SHELL_ENDED_NOTICE =
  '\r\n\x1b[0;2mThe shell ended. Click "Restart terminal" to start a new one.\x1b[0m\x1b[?25l'

/** The instances whose shell ended; a restart makes a new instance. */
const ended = new WeakSet<Terminal>()

/** Say in `xterm` that its shell ended, and stop taking keys nothing reads. */
export function showShellEnded(xterm: Terminal | null): void {
  if (!xterm || ended.has(xterm)) return
  ended.add(xterm)
  xterm.options.disableStdin = true
  xterm.write(SHELL_ENDED_NOTICE)
}

/** Whether the shell behind `xterm` ended by itself. */
export function hasShellEnded(xterm: Terminal | null): boolean {
  return xterm !== null && ended.has(xterm)
}
