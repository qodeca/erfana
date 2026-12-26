// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The terminal links' questions to the disk: does this path exist?
 *
 * @module terminalPathDisk
 */
import { createPathCache, normalizePath, resolvePath } from '../utils/filePathLinks.logic'
import type { FindFile } from '../utils/pathProbe.logic'
import { logger } from '../utils/logger'
import { fileGateway } from '../services/fileGateway'

/** Shared by every terminal, so an answer survives a terminal restart. */
const pathCache = createPathCache(100, 30000)

/** Reads the terminal's working folder, or null when it is not known. */
export type GetCwd = () => Promise<string | null>

export interface PathAnswer {
  exists: boolean
  absolutePath?: string
}

/** Whether `path` exists, from the cache or from main. A failed question answers no and is not cached. */
export async function validatePath(path: string): Promise<PathAnswer> {
  const cached = pathCache.get(path)
  if (cached) return { exists: cached.exists, absolutePath: cached.absolutePath || undefined }

  try {
    // Inside the project or not: main warns before the first one outside opens
    const { exists, absolutePath } = await fileGateway.validatePath({ filePath: path })
    pathCache.set(path, { exists, absolutePath: exists ? absolutePath || null : null, timestamp: Date.now() })
    return { exists, absolutePath: exists ? absolutePath : undefined }
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : String(e)
    logger.warn(`[FileLinks] Path validation error: ${errorMsg}`)
    return { exists: false }
  }
}

/** Finds a path as it is written: absolute, from the home folder, or from the working folder. */
export function createFileFinder(getCwd: GetCwd, projectRoot: string | null): FindFile {
  return async (path) => {
    const isAbsolute = /^(?:[\\/]|~[\\/]|[A-Za-z]:)/.test(path)
    const asked = isAbsolute ? path : normalizePath(resolvePath(path, (await getCwd()) || '', projectRoot || ''))
    const answer = await validatePath(asked)
    return answer.exists ? (answer.absolutePath ?? asked) : null
  }
}
