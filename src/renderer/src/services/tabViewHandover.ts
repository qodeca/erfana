// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the user is in a tab, kept when the tab's file gets a new path.
 *
 * A tab's content is keyed by its file, so after a rename or a move the content
 * mounts anew, at the top of the text. Each mounted content offers its place
 * here under its path; the move hands it over to the new path, and the content
 * that mounts there takes it (`hooks/useTabViewHandover.ts`).
 *
 * In memory only, and nothing waits for long: content that never mounts (the
 * file could not be read) must not give an old place to a later tab.
 */
import type * as monaco from 'monaco-editor'
import { loggableError } from '../utils/errorUtils'
import { logger } from '../utils/logger'

/** How far a page is scrolled, in px. */
export interface ScrollPlace {
  readonly top: number
  readonly left: number
}

/** What each kind of tab hands over: the source code tab its cursor, selection and scroll place. */
export interface TabViews {
  readonly editor: monaco.editor.ICodeEditorViewState
  readonly markdown: ScrollPlace
}

/** A place nobody took by then is dropped. */
export const HANDOVER_TTL_MS = 10_000

type TabView = TabViews[keyof TabViews]

const readers = new Map<string, () => TabView | null>()
const waiting = new Map<string, { readonly view: TabView; readonly since: number }>()

const keyOf = (kind: keyof TabViews, filePath: string): string => `${kind}|${filePath}`

/** Lets a move ask this content where the user is. Returns the function that stops it. */
export function offerTabView<K extends keyof TabViews>(
  kind: K,
  filePath: string,
  read: () => TabViews[K] | null
): () => void {
  const key = keyOf(kind, filePath)
  readers.set(key, read)
  return () => {
    // The content of a second tab may have taken the key meanwhile
    if (readers.get(key) === read) readers.delete(key)
  }
}

/** The tab of `oldPath` shows `newPath` from now on: call it while the old content is still mounted. */
export function handOverTabView(kind: keyof TabViews, oldPath: string, newPath: string): void {
  const view = readView(keyOf(kind, oldPath)) ?? takeTabView(kind, oldPath)
  if (view !== null) waiting.set(keyOf(kind, newPath), { view, since: Date.now() })
}

/** The place handed over to this path, once; `null` when there is none. */
export function takeTabView<K extends keyof TabViews>(kind: K, filePath: string): TabViews[K] | null {
  const key = keyOf(kind, filePath)
  const found = waiting.get(key)
  waiting.delete(key)
  if (found === undefined || Date.now() - found.since > HANDOVER_TTL_MS) return null
  // The key names the kind, so what waits under it is of that kind
  return found.view as TabViews[K]
}

/** A place that cannot be read is no reason to fail the move, which is already done on the disk. */
function readView(key: string): TabView | null {
  try {
    return readers.get(key)?.() ?? null
  } catch (error) {
    logger.warn('Could not read where the user is in a tab', { error: loggableError(error)?.message })
    return null
  }
}
