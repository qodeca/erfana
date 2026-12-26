// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the reader is in the preview.
 *
 * The dock takes a hidden tab out of the page, and the engine then forgets how
 * far it was scrolled. The place is kept here and put back when the tab is
 * shown again. A jump to a heading asked for meanwhile wins, once it finds the
 * heading: a link to one that does not exist leaves the reader where they were.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { useHeadingJumps } from './headingJumps'

interface Place {
  readonly top: number
  readonly left: number
}

/**
 * Keeps the scroll place of `previewRef` while its tab is hidden.
 *
 * @returns forgets the kept place: the preview is on its way somewhere else
 */
export function useKeptScroll(previewRef: RefObject<HTMLElement>, isVisible: boolean): () => void {
  const kept = useRef<Place | null>(null)

  // Before paint, so the reader never sees the top of the document first
  useLayoutEffect(() => {
    const preview = previewRef.current
    if (!isVisible || preview === null) return undefined
    if (kept.current !== null) {
      preview.scrollTop = kept.current.top
      preview.scrollLeft = kept.current.left
    }
    const onScroll = (): void => {
      // Out of the page there is no place to read: it says 0
      if (preview.isConnected) kept.current = { top: preview.scrollTop, left: preview.scrollLeft }
    }
    preview.addEventListener('scroll', onScroll, { passive: true })
    return () => preview.removeEventListener('scroll', onScroll)
  }, [previewRef, isVisible])

  return useCallback(() => {
    kept.current = null
  }, [])
}

/** The preview's scroll: the kept place, and the jumps that links in other files ask for. */
export function usePreviewScroll(filePath: string | undefined, previewRef: RefObject<HTMLElement>, isVisible: boolean): void {
  const forgetPlace = useKeptScroll(previewRef, isVisible)
  useHeadingJumps(filePath, previewRef, forgetPlace)
}
