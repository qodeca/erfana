// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `file://` addresses in terminal text, as the file paths they name.
 *
 * Only a local address counts (no host, or `localhost`): `file://server/share`
 * would reach out to another machine. Whether the file exists and may be opened
 * is checked by the caller, as for any other path.
 *
 * @module fileUrlLinks.logic
 */
import { readPrintedFileAddress, type FileReading } from '../../../shared/terminal/fileAddress'
import { detectFilePaths, type FilePathMatch } from './filePathLinks.logic'
import { isWindows } from './platform'
import { trimSentence } from './trimSentence'

const FILE_URL = /\bfile:\/\/(?:localhost)?(\/[^\s"'<>`|]{1,2048})/gi

/** A file named in terminal text. */
export interface TerminalFileMatch extends FilePathMatch {
  /** Longer names the same text may be, for a file that is really called so (`notes:12`, `c#.md`); asked first, in order */
  readonly longerNames?: readonly FileReading[]
  /** A `file://` address: it names one place, so no file elsewhere with the same name will do */
  readonly exactOnly?: boolean
}

/** A coded separator is part of a name and no name can hold one, as `fileURLToPath` in main says too. */
const hidesSeparator = (encoded: string): boolean => (isWindows() ? /%2f|%5c/i : /%2f/i).test(encoded)

/** The path an address's path part names, or null when its %-codes are broken or hide a NUL or a separator. */
function decodePath(encoded: string): string | null {
  if (hidesSeparator(encoded)) return null
  try {
    const path = decodeURIComponent(encoded)
    if (path.includes('\0') || path.startsWith('//')) return null
    // file:///C:/work/a.md
    return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path
  } catch {
    return null
  }
}

/**
 * Find local `file://` addresses.
 *
 * @param text - One logical line
 * @returns Matches whose span is the whole address and whose `path` is the file
 */
export function detectFileUrls(text: string): TerminalFileMatch[] {
  const matches: TerminalFileMatch[] = []
  for (const found of text.matchAll(FILE_URL)) {
    const fullMatch = trimSentence(found[0])
    const encoded = fullMatch.slice(found[0].length - found[1].length)
    const readings = readPrintedFileAddress(encoded).flatMap((reading) => {
      const path = decodePath(reading.path)
      return path ? [{ ...reading, path }] : []
    })
    const shortest = readings.at(-1)
    if (!shortest) continue
    matches.push({
      fullMatch,
      path: shortest.path,
      exactOnly: true,
      longerNames: readings.slice(0, -1),
      line: shortest.line,
      column: shortest.column,
      startIndex: found.index,
      endIndex: found.index + fullMatch.length
    })
  }
  return matches
}

const withWholeName = (match: FilePathMatch): TerminalFileMatch =>
  match.fullMatch === match.path ? match : { ...match, longerNames: [{ path: match.fullMatch }] }

/** A `file://` address of any kind, also on another computer. */
const ANY_FILE_URL = /\bfile:\/\/[^\s"'<>`|]*/gi

/** Tells whether a part of `text` lies in a `file://` address: that leads to the file it names, never to a path within it. */
export function createAddressCheck(text: string): (part: Pick<FilePathMatch, 'startIndex' | 'endIndex'>) => boolean {
  const addresses = [...text.matchAll(ANY_FILE_URL)].map(({ 0: { length }, index }) => ({ start: index, end: index + length }))
  return ({ startIndex, endIndex }) => addresses.some(({ start, end }) => startIndex < end && start < endIndex)
}

/** Every file named in a line of terminal text: `file://` addresses first, then the plain paths outside them. */
export function detectTerminalFiles(text: string): TerminalFileMatch[] {
  const isInAddress = createAddressCheck(text)
  const paths = detectFilePaths(text).filter((match) => !isInAddress(match))
  return [...detectFileUrls(text), ...paths.map(withWholeName)]
}
