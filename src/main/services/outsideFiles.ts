// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Files outside the open project that the user opened from the terminal.
 *
 * Reads, writes and watches are confined to the project. This is the one
 * exception, and it is per file: a channel that opts in (`outside: 'opened'`)
 * also accepts a path whose REAL path was opened here. A folder is never added,
 * and a file later replaced by a link resolves to another real path, so it is
 * refused again. The list lives in main and dies with the window's process.
 *
 * @module services/outsideFiles
 */
export class OutsideFiles {
  private readonly opened = new Set<string>()

  /** Accept one file, by the name it was opened under and by its real path. */
  allow(requested: string, real: string): void {
    this.opened.add(requested)
    this.opened.add(real)
  }

  /** Whether exactly this path was opened. */
  has(filePath: string): boolean {
    return this.opened.has(filePath)
  }

  /** Forget every file (tests). */
  clear(): void {
    this.opened.clear()
  }
}

export const outsideFiles = new OutsideFiles()
