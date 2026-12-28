// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.

/** How many names a shortened list shows. */
const SHOWN_NAMES = 3

/**
 * File names for a sentence. A long list is shortened, so that a question about
 * many tabs still fits on the screen: `a.md, b.md, c.md and 27 more`.
 */
export function listFileNames(fileNames: readonly string[]): string {
  // "and 1 more" would take the place of the name itself
  if (fileNames.length <= SHOWN_NAMES + 1) return fileNames.join(', ')
  return `${fileNames.slice(0, SHOWN_NAMES).join(', ')} and ${fileNames.length - SHOWN_NAMES} more`
}
