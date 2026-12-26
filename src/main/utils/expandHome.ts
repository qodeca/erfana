// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { homedir } from 'os'
import { join } from 'path'

/** `~/notes.md` as the shell means it: below the user's home folder. Any other path is returned as it is. */
export function expandHome(filePath: string): string {
  return /^~[\\/]/.test(filePath) ? join(homedir(), filePath.slice(2)) : filePath
}
