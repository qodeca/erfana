// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The terminal links' search for a file by name on an incomplete project tree.
 *
 * @module projectNameSearch
 */
import type { NameSearchResult } from '../utils/smartPathResolver.logic'
import { logger } from '../utils/logger'
import { fileGateway } from '../services/fileGateway'
import { getLastSeenProjectGeneration } from '../services/projectGeneration'

/**
 * Name searches on a truncated tree, by project session generation + project
 * + lower-case name, so a reopened project never reuses an older answer; same
 * lifetime as the path cache in `useTerminalFileLinks.ts`
 */
const NAME_SEARCH_TTL_MS = 30_000
const NAME_SEARCH_CACHE_MAX = 100
const nameSearchCache = new Map<string, { result: NameSearchResult; at: number }>()
/** Searches in flight by the same key: every line and terminal asking shares one */
const nameSearchInFlight = new Map<string, Promise<NameSearchResult>>()
export const NOTHING_FOUND: NameSearchResult = { paths: [], truncated: false }
/** A search that failed: nothing found, and the search did not finish */
const SEARCH_FAILED: NameSearchResult = { paths: [], truncated: true }

/**
 * Files named `filename` in the project, from main's bounded search. One
 * search per key is in flight at a time, and an answer is cached for
 * {@link NAME_SEARCH_TTL_MS} so hovering a line does not repeat it – except a
 * failure, or a cut-short search that found nothing (main may have been busy),
 * which the next hover asks again. A failure answers nothing, `truncated`:
 * the search did not finish.
 */
export function searchProjectByName(projectRoot: string, filename: string): Promise<NameSearchResult> {
  const key = `${getLastSeenProjectGeneration() ?? ''}\0${projectRoot}\0${filename.toLowerCase()}`
  const cached = nameSearchCache.get(key)
  if (cached && Date.now() - cached.at < NAME_SEARCH_TTL_MS) return Promise.resolve(cached.result)
  const running = nameSearchInFlight.get(key)
  if (running) return running
  const search = (async (): Promise<NameSearchResult> => {
    try {
      const { paths, truncated } = await fileGateway.findByName({ dirPath: projectRoot, name: filename })
      const result = { paths, truncated }
      if (paths.length > 0 || !truncated) {
        if (nameSearchCache.size >= NAME_SEARCH_CACHE_MAX) nameSearchCache.clear()
        nameSearchCache.set(key, { result, at: Date.now() })
      }
      return result
    } catch (e) {
      logger.warn('[FileLinks] Name search failed', { error: e instanceof Error ? e.name : typeof e })
      return SEARCH_FAILED
    } finally {
      nameSearchInFlight.delete(key)
    }
  })()
  nameSearchInFlight.set(key, search)
  return search
}

/** Forget cached name searches (tests). */
export function clearNameSearchCache(): void {
  nameSearchCache.clear()
  nameSearchInFlight.clear()
}
