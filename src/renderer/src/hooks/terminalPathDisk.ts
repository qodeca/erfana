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
import { isWindows } from '../utils/platform'
import { fileGateway } from '../services/fileGateway'

/** Different paths one row may ask main about, whatever it holds. */
export const MAX_QUESTIONS_PER_ROW = 100

/** Holds the answers of several full rows. Shared by every terminal, so an answer survives a terminal restart. */
const pathCache = createPathCache(10 * MAX_QUESTIONS_PER_ROW, 30000)
/** Questions main has not answered yet: all who ask the same one share it. */
const inFlight = new Map<string, Promise<PathAnswer>>()

/** Reads the terminal's working folder, or null when it is not known. */
export type GetCwd = () => Promise<string | null>

export interface PathAnswer {
  exists: boolean
  absolutePath?: string
}

/** Asks whether a path exists. */
export type AskDisk = (path: string) => Promise<PathAnswer>

const NOT_THERE: PathAnswer = { exists: false }

/** A Windows name has no colon after the drive's, so `a.ts:12` is never one there. */
const isImpossibleName = (path: string): boolean => isWindows() && path.indexOf(':', 2) !== -1

/** Whether `path` exists, from the cache or from main. */
function validatePath(path: string): Promise<PathAnswer> {
  if (isImpossibleName(path)) return Promise.resolve(NOT_THERE)
  const cached = pathCache.get(path)
  if (cached) return Promise.resolve({ exists: cached.exists, absolutePath: cached.absolutePath || undefined })
  const running = inFlight.get(path)
  if (running) return running
  const question = askMain(path).finally(() => inFlight.delete(path))
  inFlight.set(path, question)
  return question
}

/** A failed question answers no and is not cached. */
async function askMain(path: string): Promise<PathAnswer> {
  try {
    // Inside the project or not: main warns before the first one outside opens
    const { exists, absolutePath } = await fileGateway.validatePath({ filePath: path })
    pathCache.set(path, { exists, absolutePath: exists ? absolutePath || null : null, timestamp: Date.now() })
    return { exists, absolutePath: exists ? absolutePath : undefined }
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : String(e)
    logger.warn(`[FileLinks] Path validation error: ${errorMsg}`)
    return NOT_THERE
  }
}

/** The questions of one row, up to {@link MAX_QUESTIONS_PER_ROW}; past that every new path is answered no. */
export class RowQuestions {
  private readonly asked = new Set<string>()

  hasRoomFor(count: number): boolean {
    return this.asked.size + count <= MAX_QUESTIONS_PER_ROW
  }

  readonly ask: AskDisk = (path) => {
    if (!this.asked.has(path) && !this.hasRoomFor(1)) return Promise.resolve(NOT_THERE)
    this.asked.add(path)
    return validatePath(path)
  }
}

/** Whether the path says itself where it starts: at the root, on a drive or in the home folder. */
export const isAbsolutePath = (path: string): boolean => /^(?:[\\/]|~[\\/]|[A-Za-z]:)/.test(path)

/** Finds a path as it is written: absolute, from the home folder, or from the working folder. */
export function createFileFinder(getCwd: GetCwd, projectRoot: string | null, ask: AskDisk): FindFile {
  return async (path) => {
    const asked = isAbsolutePath(path) ? path : normalizePath(resolvePath(path, (await getCwd()) || '', projectRoot || ''))
    const answer = await ask(asked)
    return answer.exists ? (answer.absolutePath ?? asked) : null
  }
}
