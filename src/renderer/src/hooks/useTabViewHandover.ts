// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The two ends of a tab's place when its file is renamed or moved in the
 * project tree (`services/tabViewHandover.ts`): the content that goes offers
 * it, the content that mounts for the new path takes it.
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type * as monaco from 'monaco-editor'
import { offerTabView, takeTabView, type ScrollPlace } from '../services/tabViewHandover'
import { useLatestRef } from './useLatestRef'

type ViewEditor = Pick<monaco.editor.ICodeEditor, 'saveViewState' | 'restoreViewState'>

/** How long a page may take to become as long as the place needs; pictures and diagrams arrive late. */
export const PAGE_GROWTH_WAIT_MS = 5000

/**
 * Keeps the cursor, the selection and the scroll place of a source code tab.
 *
 * @param filePath - The tab's file
 * @param getEditor - The editor mounted now, if any
 * @returns Call it with an editor that is up and has its text
 */
export function useEditorViewHandover(
  filePath: string | undefined,
  getEditor: () => ViewEditor | null | undefined
): (editor: ViewEditor) => void {
  const getEditorRef = useLatestRef(getEditor)
  useEffect(() => {
    if (filePath === undefined) return undefined
    return offerTabView('editor', filePath, () => getEditorRef.current()?.saveViewState() ?? null)
  }, [filePath, getEditorRef])

  return useCallback(
    (editor) => {
      const view = filePath === undefined ? null : takeTabView('editor', filePath)
      if (view !== null) editor.restoreViewState(view)
    },
    [filePath]
  )
}

/**
 * Keeps the scroll place of a Markdown preview.
 *
 * The page is drawn in steps, so the place is taken once the page is long
 * enough. A scroll by the user or a jump to a heading meanwhile wins. A tab in
 * the background gets its place when it is shown: out of the page, nothing scrolls.
 *
 * @param filePath - The tab's file
 * @param scrollerRef - The element that scrolls
 * @param isVisible - dockview draws this tab
 */
export function useScrollHandover(
  filePath: string | undefined,
  scrollerRef: RefObject<HTMLElement>,
  isVisible: boolean
): void {
  /** Where the user was last; a hidden tab's element says 0. */
  const place = useRef<ScrollPlace | null>(null)
  /** Handed over and not reached yet. */
  const owed = useRef<ScrollPlace | null>(null)

  useEffect(() => {
    if (filePath === undefined) return undefined
    owed.current = takeTabView('markdown', filePath) ?? owed.current
    return offerTabView('markdown', filePath, () => owed.current ?? place.current)
  }, [filePath])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!isVisible || scroller === null) return undefined
    const stopWaiting = owed.current === null ? () => {} : scrollOnceLongEnough(scroller, owed.current)
    const onScroll = (): void => {
      if (!scroller.isConnected) return
      stopWaiting()
      owed.current = null
      place.current = { top: scroller.scrollTop, left: scroller.scrollLeft }
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      stopWaiting()
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [filePath, scrollerRef, isVisible])
}

/** Goes to `place` now, or as soon as the page reaches that far. Returns the function that stops the wait. */
function scrollOnceLongEnough(scroller: HTMLElement, { top, left }: ScrollPlace): () => void {
  const go = (): boolean => {
    if (scroller.scrollHeight - scroller.clientHeight < top) return false
    scroller.scrollTop = top
    scroller.scrollLeft = left
    return true
  }
  if (go()) return () => {}

  const stop = (): void => {
    observer.disconnect()
    clearTimeout(timer)
  }
  const observer = new MutationObserver(() => {
    if (go()) stop()
  })
  const timer = setTimeout(stop, PAGE_GROWTH_WAIT_MS)
  observer.observe(scroller, { childList: true, subtree: true, attributes: true })
  return stop
}
