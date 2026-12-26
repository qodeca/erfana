// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Fit the terminal to its container only when the container has a usable size.
 *
 * Collapsing the terminal panel sets its width to 0 px but keeps it mounted.
 * FitAddon then clamps to 2 columns, xterm reflows the whole scrollback to 2
 * columns, and the PTY tells the program (an agent's TUI) that the terminal is
 * 2 columns wide. Expanding again cannot undo it: the history is reflowed one
 * letter per line and rows past the scrollback limit are gone (#465).
 *
 * Every fit goes through {@link fitTerminalIfUsable}: below the floor the fit
 * and the PTY resize are skipped, so the terminal keeps its last good size.
 *
 * @module terminalFit
 */

import { DEFAULT_TERMINAL_FONT_SIZE } from '../../../../../shared/ipc/global-settings-schema'

/**
 * Narrowest size a fit may apply at the default text size; below it the
 * container is hidden or collapsed. Larger text lowers both floors in step, so
 * the smallest container that is fitted keeps the same size on the screen.
 */
export const MIN_FIT_COLS = 20
/** Fewest rows a fit may apply. */
export const MIN_FIT_ROWS = 3

/** What `FitAddon` this module needs. */
export interface FitAddonLike {
  proposeDimensions(): { cols: number; rows: number } | undefined
  fit(): void
}

/** What `Terminal` this module needs. */
export interface TerminalSizeLike {
  readonly cols: number
  readonly rows: number
  readonly options?: { readonly fontSize?: number }
}

/**
 * Whether a proposed size is one the terminal and its program may take.
 *
 * @param dims - FitAddon's proposed size, or undefined when it cannot measure
 * @param fontSize - The terminal's text size in px
 */
export function isUsableFit(
  dims: { cols: number; rows: number } | undefined,
  fontSize: number = DEFAULT_TERMINAL_FONT_SIZE
): dims is { cols: number; rows: number } {
  const scale = Math.min(1, DEFAULT_TERMINAL_FONT_SIZE / fontSize)
  return (
    dims !== undefined &&
    Number.isFinite(dims.cols) &&
    Number.isFinite(dims.rows) &&
    dims.cols >= Math.floor(MIN_FIT_COLS * scale) &&
    // FitAddon never proposes less than 1 row, so a floor of 1 would guard nothing
    dims.rows >= Math.max(2, Math.floor(MIN_FIT_ROWS * scale))
  )
}

/**
 * Fit the terminal when its container has a usable size.
 *
 * @param fitAddon - The terminal's FitAddon, or null before it exists
 * @param xterm - The terminal, or null before it exists
 * @returns The terminal's whole-number size after the fit, for the PTY resize;
 *   null when the fit was skipped (no terminal, or a hidden or tiny container),
 *   in which case the caller must not resize the PTY either
 */
export function fitTerminalIfUsable(
  fitAddon: FitAddonLike | null | undefined,
  xterm: TerminalSizeLike | null | undefined
): { cols: number; rows: number } | null {
  if (!fitAddon || !xterm) return null
  const fontSize = xterm.options?.fontSize
  if (!isUsableFit(fitAddon.proposeDimensions(), fontSize)) return null
  fitAddon.fit()
  // The size the terminal took is what reaches the PTY, so it is checked too
  const size = { cols: Math.floor(xterm.cols), rows: Math.floor(xterm.rows) }
  return isUsableFit(size, fontSize) ? size : null
}
