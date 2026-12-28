// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The smallest main window, frame included: both activity bars (48 px each) and
 * the panels' own minimum widths (`MIN_SIZES` in the renderer's
 * `AppDockLayout.tsx`: project 170, editor 400, terminal 170), plus room for the
 * Windows frame. Narrower, the terminal was pushed out of the window (DT-033).
 */
export const MIN_WINDOW_SIZE = { minWidth: 860, minHeight: 500 } as const
