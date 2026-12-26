// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The folder for temporary files that show or say something about the user:
 * screenshots, camera photos, sound to transcribe.
 *
 * macOS and Windows give each user a temp folder of their own. Linux's `/tmp`
 * is shared, and a new file there is readable by everyone, so Erfana makes a
 * folder only this user can open.
 */
import { lstatSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logger } from '../services/LoggingService'

/** Used when somebody else holds the usual name. */
let ownFolder: string | null = null

export function privateTempDir(platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'linux') return tmpdir()
  const usual = join(tmpdir(), `erfana-${process.getuid?.() ?? 'user'}`)
  try {
    mkdirSync(usual, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  if (isPrivateFolder(usual)) return usual
  if (ownFolder === null || !isPrivateFolder(ownFolder)) {
    logger.warn('The usual temp folder is open to others or not ours; using a new one for this run')
    ownFolder = mkdtempSync(`${usual}-`)
  }
  return ownFolder
}

/** A real folder (never a link) of this user, closed to everyone else. */
function isPrivateFolder(path: string): boolean {
  const stats = lstatSync(path, { throwIfNoEntry: false })
  return stats !== undefined && stats.isDirectory() && stats.uid === process.getuid?.() && (stats.mode & 0o077) === 0
}
