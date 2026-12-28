// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Words of the tabs that show a file. */

/** What a tab shows, for a file that can have two tabs; the icon says the same to the eye. */
export const SOURCE_CODE_VIEW = 'source code'

export const EDITOR_TAB_COPY = {
  /** Follows the file name, in the tooltip and for a screen reader */
  view: (view: string): string => ` – ${view}`,
  close: (fileName: string, view?: string): string => `Close ${fileName}${view === undefined ? '' : ` ${view}`}`
} as const
