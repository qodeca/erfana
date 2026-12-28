// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The editor panel's two touch points with "follow the file on disk" that are
 * not the tracker itself (#478, plan S14):
 *
 * - the initial read, through the classified `file-watch:readText` (10 MiB
 *   limit on open as on refresh – Q2): its stamp is the tracker's baseline
 *   (G3), and a file the editor cannot show fails the load with words that say
 *   why, so "Try again" is the Reload the owner asked for; a file being
 *   written or briefly locked is read again first (G3, L2 – QG-8 S4);
 * - which save the panel's trigger is for the save add-on (F7): only an
 *   autosave is conditional; Cmd/Ctrl+S on a deleted tab is Restore file.
 *
 * @module components/Panels/editorFreshness.logic
 */
import { BOM_CHAR } from '../../../../shared/comments/encoding'
import type { FileStamp, ReadOutcome, TextReadReply } from '../../../../shared/freshness/freshnessTypes'
import { readWithRetry } from '../../../../shared/freshness/readWithRetry'
import { delay } from '../../../../shared/freshness/settleRead'
import { FRESHNESS_LIMITS, TIMING_PROFILES } from '../../../../shared/freshness/timingProfiles'
import type { SaveTrigger as AddOnTrigger } from '../../../../shared/freshness/saveAddOn'
import { freshnessEnvironment } from '../../services/freshness/windowFreshness'
import { formatMegabytes } from '../FileConflictNotification/freshnessNoticeCopy'
import type { SaveTrigger } from './fileTabPanel.logic'

/** The text of a file the editor opens, with the stamp of what was read. */
export interface EditorText {
  readonly content: string
  readonly stamp: FileStamp
}

/** Why the editor could not open a file, in words for the load error ("…could not be opened: <why>."). */
export function openFailureReason(reply: Exclude<TextReadReply, { status: 'ok' }>): string {
  switch (reply.status) {
    case 'too-large':
      return `it is too large to show here (${formatMegabytes(reply.size)}; limit ${formatMegabytes(FRESHNESS_LIMITS.editorTextMaxBytes)})`
    case 'binary':
      return 'it does not contain text Erfana can show'
    case 'unsupported-encoding':
      return 'it uses a text encoding Erfana cannot show (UTF-16 or UTF-32)'
    case 'unsupported':
      return 'it is not a regular file'
    case 'missing':
      return 'it no longer exists on disk'
    case 'busy':
      return 'it was being written; try again in a moment'
    case 'unreadable':
      return 'it cannot be read right now (it may be locked or access is denied)'
    case 'outside-project':
      return 'it is outside the project'
  }
}

/** What to do about a file that has the wrong kind of content or size, by the reason above. */
const FAILURE_ADVICE: ReadonlyArray<readonly [RegExp, string]> = [
  [/could not be opened: it is too large to show here/, 'Open it in another app, or split it into smaller files'],
  [/could not be opened: it does not contain text/, 'Open it in another app'],
  [/could not be opened: it uses a text encoding/, 'Save it as UTF-8 in another app, then try again'],
  [/could not be opened: it is (?:not a regular file|outside the project)/, 'Open it in another app']
]

/** The advice under a load error; `message` is the whole sentence, with its {@link openFailureReason}. */
export function openFailureAdvice(message: string): string {
  return FAILURE_ADVICE.find(([reason]) => reason.test(message))?.[1] ?? 'Check that the file still exists and can be read'
}

/** Answers that may be gone a moment later: a file moving while read, a lock. */
function isPassing(reply: TextReadReply): boolean {
  return reply.status === 'busy' || reply.status === 'unreadable'
}

/**
 * Read `filePath` for the editor. A `busy` or `unreadable` answer is read
 * again with the editor profile's retry delays (a `busy` one waits the settle
 * time first), so opening a file an agent is writing does not fail.
 *
 * @throws {Error} When the file cannot be shown; the message is the reason
 */
export async function readEditorText(filePath: string): Promise<EditorText> {
  const { source, clock } = freshnessEnvironment()
  const profile = TIMING_PROFILES.editor
  let reply = { status: 'unreadable' } as TextReadReply // set by every attempt
  await readWithRetry(
    async (): Promise<ReadOutcome<null>> => {
      reply = await source.readText(filePath)
      if (reply.status === 'busy') await delay(clock, profile.settleMs)
      // Only `failed` is retried; any other answer ends the loop and `reply` keeps it
      return isPassing(reply) ? { status: 'failed' } : { status: 'missing' }
    },
    { clock, delaysMs: profile.readRetryDelaysMs }
  )
  if (reply.status === 'ok') return { content: reply.text, stamp: reply.stamp }
  throw new Error(openFailureReason(reply))
}

/**
 * A file's text as the editor holds it, and the byte order mark the file starts
 * with (`''` for none). The mark is not a letter of the text: Monaco drops it
 * from a new model but keeps it in an edit, so an outside change would put an
 * invisible character at the start of line 1.
 */
export function splitByteOrderMark(content: string): { readonly mark: string; readonly text: string } {
  return content.startsWith(BOM_CHAR) ? { mark: BOM_CHAR, text: content.slice(BOM_CHAR.length) } : { mark: '', text: content }
}

/**
 * The save add-on's trigger for a panel save (F7): an autosave is conditional;
 * the tab's own Cmd/Ctrl+S on a deleted file restores it; everything else is
 * an unconditional, explicit save.
 *
 * @param onlyIfUnchanged - The save must be conditional whoever asked for it (an export)
 */
export function saveTriggerFor(trigger: SaveTrigger, isFileDeleted: boolean, onlyIfUnchanged = false): AddOnTrigger {
  if (trigger === 'autosave' || onlyIfUnchanged) return 'autosave'
  if (trigger === 'user' && isFileDeleted) return 'restore'
  return 'explicit'
}

/** What {@link holdEditorScroll} needs of a Monaco editor. */
interface ScrollableEditor {
  getScrollTop(): number
  getScrollLeft(): number
  setScrollTop(top: number): void
  setScrollLeft(left: number): void
}

/**
 * Remember where the editor is scrolled to.
 *
 * @returns Puts the scroll back on the next frame, after the new text is
 *   committed; does nothing without an editor
 */
export function holdEditorScroll(editor: ScrollableEditor | null | undefined): () => void {
  if (!editor || typeof editor.getScrollTop !== 'function') return () => {}
  const top = editor.getScrollTop()
  const left = editor.getScrollLeft()
  return () => {
    requestAnimationFrame(() => {
      editor.setScrollTop(top)
      editor.setScrollLeft(left)
    })
  }
}
