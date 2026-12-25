// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Find paths by asking the disk, not by their spelling.
 *
 * `detectFilePaths` knows a path by its shape, so it misses a name with spaces,
 * brackets, no extension or a leading `~/`, and it cannot tell where such a name
 * ends. A probe takes a place where a path can start and offers the longest
 * reading first; the first one that is a real file is the path.
 *
 * @module pathProbe.logic
 */
import { parseLineColumn, type FilePathMatch } from './filePathLinks.logic'
import { crossesBreak, type JoinSegment } from './cliWrapJoin.logic'
import { trimSentence } from './trimSentence'

/** Text to look in; `segments` when it was joined from rows. */
export interface ProbeText {
  readonly text: string
  readonly segments: readonly JoinSegment[] | null
  /** Only a path that crosses a row break counts */
  readonly crossingOnly: boolean
}

/** A path that is a real file. */
export interface RealFile {
  readonly match: FilePathMatch
  readonly absolutePath: string
  readonly segments: readonly JoinSegment[] | null
}

/** Answers with the absolute path when the file exists, else null. */
export type FindFile = (path: string) => Promise<string | null>

/** Bounds on the questions one row may ask */
const MAX_STARTS = 8
const MAX_WORDS = 6
const MAX_LENGTH = 1024

/** After a space, a bracket, a quote or a table border: `/`, `~/`, `./`, `../`, `C:\\` or `name/`. */
const START = /(?<=^|[\s([{"'`=,|│])(?:~[\\/]|\/(?!\/)|\.{1,2}[\\/]|[A-Za-z]:[\\/]|[\p{L}\p{N}_.@+-]+[\\/](?!\/))/gu
/** What no reading goes past: a quote, a table border, or a gap wider than one space. */
const STOP = /["'`<>|│\t]|\s{2,}/

/** The readings of the text from `start`, longest first. */
function readings(text: string, start: number): FilePathMatch[] {
  const rest = text.slice(start, start + MAX_LENGTH).split(STOP, 1)[0]
  const ends = [...rest.matchAll(/\s|$/g)].map((m) => m.index).slice(0, MAX_WORDS)
  const seen = new Set<string>()
  const found: FilePathMatch[] = []
  for (const end of ends.reverse()) {
    const fullMatch = trimSentence(rest.slice(0, end))
    if (fullMatch.length < 2 || seen.has(fullMatch)) continue
    seen.add(fullMatch)
    found.push({ fullMatch, ...parseLineColumn(fullMatch), startIndex: start, endIndex: start + fullMatch.length })
  }
  return found
}

/**
 * The real files named in one text, in reading order.
 *
 * @param source - The text, and how it was joined
 * @param findFile - Asks whether a path is a file
 */
export async function findRealFiles(source: ProbeText, findFile: FindFile): Promise<RealFile[]> {
  const { text, segments, crossingOnly } = source
  const files: RealFile[] = []
  let coveredTo = 0
  for (const { index } of [...text.matchAll(START)].slice(0, MAX_STARTS)) {
    if (index < coveredTo) continue
    for (const match of readings(text, index)) {
      if (crossingOnly && !(segments && crossesBreak(match.startIndex, match.endIndex, segments))) continue
      const absolutePath = await findFile(match.path)
      if (absolutePath === null) continue
      files.push({ match, absolutePath, segments })
      coveredTo = match.endIndex
      break
    }
  }
  return files
}
