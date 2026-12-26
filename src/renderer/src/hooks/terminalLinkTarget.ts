// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What a path found by its spelling leads to: one file, several to choose from,
 * or a name to search for; and what a click on it does.
 *
 * @module terminalLinkTarget
 */
import type { FileNode } from '../../../preload/index'
import { isSearchableBareName, normalizePath, resolvePath, type FilePathMatch } from '../utils/filePathLinks.logic'
import { MAX_PRINTED_READINGS } from '../../../shared/terminal/fileAddress'
import type { TerminalFileMatch } from '../utils/fileUrlLinks.logic'
import type { FilenameIndex } from '../utils/filenameIndex'
import type { PathScore } from '../utils/pathScoring'
import { extractFilenameFromPath, mergeNameSearch, resolvePathSmart } from '../utils/smartPathResolver.logic'
import { NOTHING_FOUND, searchProjectByName } from './projectNameSearch'
import { isAbsolutePath, type AskDisk, type GetCwd } from './terminalPathDisk'

/** Where to look for a path. */
export interface LinkLookup {
  readonly getCwd: GetCwd
  readonly projectRoot: string | null
  readonly files: FileNode[]
  readonly treeTruncated: boolean
  readonly getIndex: () => FilenameIndex
  readonly ask: AskDisk
}

/** What a click may call. */
export interface LinkActions {
  onFileOpen: (filePath: string, line?: number, column?: number) => void
  onShowPicker?: (candidates: PathScore[], query: string, options?: { incomplete?: boolean }) => Promise<string | null>
  onNameNotFound?: (filename: string, details: { cutShort: boolean }) => void
}

/**
 * The most paths {@link findLinkTarget} asks about: the readings of an address.
 * A plain path needs fewer: the whole name, the path, and the path with its `@`.
 */
export const QUESTIONS_PER_TARGET = MAX_PRINTED_READINGS

export interface LinkTarget {
  /** The match, without a line when its ending belongs to the name */
  readonly match: FilePathMatch
  /** The file, the best of `candidates`, or null when only a search can find it */
  readonly path: string | null
  /** More than one file matches */
  readonly candidates: PathScore[] | null
  /** Found by its name in the project tree, not at the path as written */
  readonly byName: boolean
  /** The tree is incomplete, so the click searches the project first */
  readonly searchesOnClick: boolean
}

type Resolution = Pick<LinkTarget, 'candidates' | 'byName'> & { path: string | null; incomplete: boolean }

/** An `@` before a path marks a file reference (`@src/a.ts`); it is not part of the name. */
const withoutAt = (path: string): string => (path.startsWith('@') ? path.slice(1) : path)

async function toAbsolute(path: string, { getCwd, projectRoot }: LinkLookup): Promise<string> {
  return normalizePath(isAbsolutePath(path) ? path : resolvePath(path, (await getCwd()) || '', projectRoot || ''))
}

/** Find a resolved path: with a file tree by its name too, unless `exactOnly`; else only where it says. */
async function resolve(
  path: string,
  { projectRoot, files, treeTruncated, getIndex, ask }: LinkLookup,
  exactOnly = false
): Promise<Resolution> {
  const nothing: Resolution = { path: null, candidates: null, byName: false, incomplete: false }
  if (exactOnly || files.length === 0) {
    const { exists, absolutePath } = await ask(path)
    return exists ? { ...nothing, path: absolutePath || path } : nothing
  }

  const found = await resolvePathSmart({
    path,
    // Already applied: `path` is relative only when there is no folder at all
    cwd: null,
    projectRoot,
    index: getIndex(),
    files,
    validateExactPath: async (asked) => (await ask(asked)).exists,
    treeTruncated
  })
  if (found.status === 'exact') return { ...nothing, path: found.resolvedPath! }
  if (found.status === 'single-match') return { ...nothing, path: found.resolvedPath!, byName: true }
  if (found.status === 'multiple-matches') {
    const candidates = found.candidates!
    return { path: candidates[0].path, candidates, byName: true, incomplete: found.incomplete === true }
  }
  return nothing
}

/** A file whose real name is longer than the path read from it (`notes:12`, `c#.md`), or null. */
async function findWholeName(match: TerminalFileMatch, lookup: LinkLookup): Promise<LinkTarget | null> {
  for (const { path, line, column } of match.longerNames ?? []) {
    const whole = await toAbsolute(withoutAt(path), lookup)
    const { exists, absolutePath } = await lookup.ask(whole)
    if (!exists) continue
    return {
      match: { ...match, path, line, column },
      path: absolutePath || whole,
      candidates: null,
      byName: false,
      searchesOnClick: false
    }
  }
  return null
}

/**
 * Find what a detected path leads to.
 *
 * @returns The target, or null when the path is no link
 */
export async function findLinkTarget(match: TerminalFileMatch, lookup: LinkLookup): Promise<LinkTarget | null> {
  const wholeName = await findWholeName(match, lookup)
  if (wholeName) return wholeName

  const written = withoutAt(match.path)
  const found = await resolve(await toAbsolute(written, lookup), lookup, match.exactOnly)
  let path = found.path

  // The @ may belong to the name after all: @types/node/index.d.ts
  if (!path && written !== match.path) {
    const withAt = await toAbsolute(match.path, lookup)
    const answer = await lookup.ask(withAt)
    if (answer.exists) path = answer.absolutePath || withAt
  }

  // On an incomplete tree a bare name the index lacks may still be on disk:
  // it is a link whose click searches for it
  const searchOnly =
    !path &&
    lookup.treeTruncated &&
    lookup.projectRoot !== null &&
    isSearchableBareName({ path: written, line: match.line, column: match.column })
  if (!path && !searchOnly) return null

  return {
    match,
    path,
    candidates: found.candidates,
    byName: found.byName || searchOnly,
    searchesOnClick: searchOnly || found.incomplete
  }
}

/** Search the project for the clicked name, on the click and never on hover (review of #320). */
async function searchAndOpen(target: LinkTarget, projectRoot: string | null, actions: LinkActions): Promise<void> {
  const { match } = target
  const name = extractFilenameFromPath(withoutAt(match.path))
  const found = projectRoot ? await searchProjectByName(projectRoot, name) : NOTHING_FOUND
  const candidates = mergeNameSearch(target.candidates?.map((c) => c.path) ?? [], found, match.path)
  if (candidates.length === 0) {
    actions.onNameNotFound?.(name, { cutShort: found.truncated })
    return
  }
  const selected = actions.onShowPicker
    ? await actions.onShowPicker(candidates, match.path, { incomplete: true })
    : candidates[0].path
  if (selected) actions.onFileOpen(selected, match.line, match.column)
}

/** What a click on the link does: open the file, asking first which one when several match. */
export async function openLinkTarget(target: LinkTarget, projectRoot: string | null, actions: LinkActions): Promise<void> {
  if (target.searchesOnClick) return searchAndOpen(target, projectRoot, actions)
  const { match } = target
  const selected =
    target.candidates && actions.onShowPicker ? await actions.onShowPicker(target.candidates, match.path) : target.path
  // Null: the picker was cancelled
  if (selected) actions.onFileOpen(selected, match.line, match.column)
}
