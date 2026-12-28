// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pure logic of the source code tab and the Markdown preview tab: document
 * statistics, file names and the rules of a save.
 *
 * @module fileTabPanel.logic
 */

import { isBlockHeader } from '../../../../shared/comments/blocks'
import { getBasename } from '../../utils/fileUtils'

/**
 * Document statistics calculated from content
 */
export interface DocumentStats {
  /** Total word count, without the comments Erfana keeps in the file */
  words: number
  /** Total character count including whitespace */
  characters: number
  /** Character count excluding whitespace */
  charactersNoSpaces: number
  /** Total number of lines */
  lines: number
  /** Estimated reading time in minutes (based on 200 WPM) */
  readingTimeMinutes: number
}

const COMMENT_OPEN = '<!--'
const COMMENT_CLOSE = '-->'

/**
 * The text without Erfana's own comment blocks: they are notes about the
 * document, hidden on its page, and one holds more words than a short document.
 * Any other HTML comment stays. A block with no end is left in.
 */
function withoutErfanaComments(content: string): string {
  let kept = ''
  let from = 0
  let open = content.indexOf(COMMENT_OPEN)
  while (open !== -1) {
    const text = open + COMMENT_OPEN.length
    const close = content.indexOf(COMMENT_CLOSE, text)
    if (close === -1) break
    const end = close + COMMENT_CLOSE.length
    if (isBlockHeader(content.slice(text, close))) {
      // A space, so that the words before and after the block do not join
      kept += `${content.slice(from, open)} `
      from = end
    }
    open = content.indexOf(COMMENT_OPEN, end)
  }
  return kept + content.slice(from)
}

/**
 * Calculates document statistics from content string.
 *
 * Statistics include word count, character counts (with and without spaces),
 * line count, and estimated reading time based on 200 words per minute.
 *
 * @param content - The document content to analyze (handles null/undefined)
 * @returns Document statistics object
 *
 * @example
 * ```ts
 * const stats = calculateStats('Hello world!\nThis is a test.')
 * // { words: 5, characters: 29, charactersNoSpaces: 24, lines: 2, readingTimeMinutes: 1 }
 *
 * // Edge case: null/undefined returns zero stats
 * const emptyStats = calculateStats(null)
 * // { words: 0, characters: 0, charactersNoSpaces: 0, lines: 0, readingTimeMinutes: 0 }
 * ```
 */
export function calculateStats(content: string | null | undefined): DocumentStats {
  // Handle null/undefined input gracefully
  if (!content) {
    return {
      words: 0,
      characters: 0,
      charactersNoSpaces: 0,
      lines: 0,
      readingTimeMinutes: 0
    }
  }

  const lines = content.split('\n').length
  const characters = content.length
  const charactersNoSpaces = content.replace(/\s/g, '').length

  // Count words (split by whitespace and filter empty strings)
  const words = withoutErfanaComments(content)
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length

  // Estimate reading time (average 200 words per minute)
  const readingTimeMinutes = Math.ceil(words / 200)

  return {
    words,
    characters,
    charactersNoSpaces,
    lines,
    readingTimeMinutes
  }
}

/**
 * Extracts file name from a file path.
 *
 * @param filePath - Full file path
 * @returns File name without directory, or '(Untitled)' if path is empty/invalid
 *
 * @example
 * ```ts
 * extractFileName('/path/to/document.md') // 'document.md'
 * extractFileName('document.md') // 'document.md'
 * extractFileName('') // '(Untitled)'
 * ```
 */
export function extractFileName(filePath: string): string {
  return getBasename(filePath) || '(Untitled)'
}

/**
 * Extracts base file name without extension.
 *
 * @param filePath - Full file path
 * @param extension - Extension to remove (default: .md)
 * @returns File name without extension
 *
 * @example
 * ```ts
 * extractBaseFileName('/path/to/document.md') // 'document'
 * extractBaseFileName('/path/to/readme.markdown', '.markdown') // 'readme'
 * ```
 */
export function extractBaseFileName(filePath: string, extension: string = '.md'): string {
  const fileName = extractFileName(filePath)
  const regex = new RegExp(`${extension}$`, 'i')
  return fileName.replace(regex, '') || 'document'
}

/**
 * Who asked for a save. It decides the two things a save may do beyond the
 * write itself:
 *
 * - `user` - the tab's own Cmd/Ctrl+S. The only trigger that may recreate a
 *   missing folder (the banner's "Save to restore it"), and it always shows a
 *   failure toast.
 * - `autosave` - never recreates a folder; a failure toast repeats only when
 *   the reason changes, since it retries every few seconds.
 * - `registry` - a save by id from outside the tab (`editorSaveRegistry`, e.g.
 *   the unsaved-changes prompt of a preview tab move). Never recreates a folder,
 *   and shows no toast: the registry contract makes the caller toast on `false`.
 */
export type SaveTrigger = 'user' | 'autosave' | 'registry'

/**
 * Whether this save may recreate the folder a deleted-state file lived in.
 *
 * @param trigger - Who asked for the save
 * @param isFileDeleted - The tab shows the "deleted on disk" banner
 */
export function shouldRecreateParentDirs(trigger: SaveTrigger, isFileDeleted: boolean): boolean {
  return trigger === 'user' && isFileDeleted
}

/**
 * Whether a failed save shows the panel's own toast (see {@link SaveTrigger}).
 *
 * @param trigger - Who asked for the save
 * @param message - This failure's toast text
 * @param lastShown - The last save-failure toast this panel showed for this
 *   file, or null after a success or a file switch
 */
export function shouldToastSaveError(
  trigger: SaveTrigger,
  message: string,
  lastShown: string | null
): boolean {
  if (trigger === 'registry') return false
  return trigger === 'user' || message !== lastShown
}

/**
 * Start tracking a save that is in flight.
 *
 * The panel keeps the promise of its running save in a ref, so a project
 * switch can wait for it (`editorSaveRegistry.flushAll`) instead of starting a
 * second write beside it.
 *
 * @param ref - The panel's in-flight ref
 * @returns A function to call when the save has finished; it clears the ref
 *   only if no newer save has replaced the promise
 */
export function trackSaveInFlight(ref: { current: Promise<void> | null }): () => void {
  let finish: () => void = () => {}
  const inFlight = new Promise<void>((resolve) => {
    finish = resolve
  })
  ref.current = inFlight
  return () => {
    finish()
    if (ref.current === inFlight) ref.current = null
  }
}

/** The part of the panel's file state a finished save settles. */
export interface SavedFileState {
  /** Document text React holds */
  content: string
  /** Unsaved edits exist (drives the tab title, autosave and the dirty dot) */
  modified: boolean
}

/**
 * The file state after a successful write, in one step.
 *
 * The write is async, so the user can type while it runs: the buffer then no
 * longer equals what was written. Taking the buffer's text and comparing it
 * with the written text in the same update means React never renders the
 * written (older) text as current, so the editor never sees a stale value
 * and the tab is never briefly shown clean while it is not.
 *
 * @param prev - File state before the update (null when no file is open)
 * @param written - Text that was written to disk
 * @param bufferNow - The editor's text right after the write, or undefined
 *   when no editor is mounted (the written text is then authoritative)
 * @returns The new file state, or null when `prev` is null
 *
 * @example
 * ```ts
 * settleSavedFile({ content: 'a', modified: true }, 'ab', 'ab')  // { content: 'ab', modified: false }
 * settleSavedFile({ content: 'a', modified: true }, 'ab', 'abc') // { content: 'abc', modified: true }
 * ```
 */
export function settleSavedFile<T extends SavedFileState>(
  prev: T | null,
  written: string,
  bufferNow: string | undefined
): T | null {
  if (!prev) return prev
  const content = bufferNow ?? written
  return { ...prev, content, modified: content !== written }
}
