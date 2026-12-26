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
import { readFileAddress } from '../../../shared/terminal/fileAddress'
import { detectFilePaths, type FilePathMatch } from './filePathLinks.logic'
import { trimSentence } from './trimSentence'

const FILE_URL = /\bfile:\/\/(?:localhost)?(\/[^\s"'<>`|]{1,2048})/gi

/** A file named in terminal text. */
export interface TerminalFileMatch extends FilePathMatch {
  /** The name with the ending read as a place (`:12`), for a file that is really called so; asked first */
  readonly wholePath?: string
}

/** The path an address's path part names, or null when its %-codes are broken or hide a NUL. */
function decodePath(encoded: string): string | null {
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
    const { whole, split } = readFileAddress(encoded)
    const reading = split ?? whole
    const path = decodePath(reading.path)
    if (!path) continue
    matches.push({
      fullMatch,
      path,
      wholePath: split ? (decodePath(whole.path) ?? undefined) : undefined,
      line: reading.line,
      column: reading.column,
      startIndex: found.index,
      endIndex: found.index + fullMatch.length
    })
  }
  return matches
}

const withWholePath = (match: FilePathMatch): TerminalFileMatch =>
  match.fullMatch === match.path ? match : { ...match, wholePath: match.fullMatch }

/** Every file named in a line of terminal text: `file://` addresses first, then plain paths. */
export function detectTerminalFiles(text: string): TerminalFileMatch[] {
  return [...detectFileUrls(text), ...detectFilePaths(text).map(withWholePath)]
}
