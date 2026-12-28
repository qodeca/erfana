// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the reader is in the preview.
 *
 * The dock takes a hidden tab out of the page, and the engine then forgets how
 * far it was scrolled. The place is kept here and put back when the tab is
 * shown again. A jump to a heading asked for meanwhile wins, once it finds the
 * heading: a link to one that does not exist leaves the reader where they were.
 *
 * Between the reading width and the full width the text wraps anew, so the same
 * distance from the top is another paragraph. The place therefore also names the
 * block at the top of the view, and a change of width goes back to that block –
 * also when it came from Settings while the tab was hidden. Chromium's own scroll
 * anchoring stands down when a `max-width` changes.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { useScrollHandover } from '../../hooks/useTabViewHandover'
import { useHeadingJumps } from './headingJumps'

/** Elements worth keeping at the top; a list, a quote or a table is searched for its own part. */
const BLOCKS =
  'p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, table, thead, tbody, tr, hr, div, section, article, details'

/** The block at the top of the view. */
interface TopBlock {
  readonly element: Element
  /** How much of the block is above the view, 0 to 1: a block that wraps anew has another height. */
  readonly passed: number
  /** Distance, in px, from the top of the view down to a block that starts below it. */
  readonly gap: number
}

interface Place {
  readonly top: number
  readonly left: number
  readonly fullWidth: boolean
  /** `null` at the very top: the reader has not left it, so there is nothing to keep. */
  readonly block: TopBlock | null
}

/** The first child that ends below `top`. Blocks follow each other down the page, so a binary search finds it. */
function firstChildBelow(parent: Element, top: number): Element | null {
  const { children } = parent
  let low = 0
  let high = children.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (children[middle].getBoundingClientRect().bottom > top) high = middle
    else low = middle + 1
  }
  return children[low] ?? null
}

/** The block at the top of the view: the innermost one, so a long list is kept by its item. Runs on every scroll event. */
function topBlockOf(preview: HTMLElement): TopBlock | null {
  const content = preview.querySelector('.markdown-preview-content')
  if (content === null) return null
  const top = preview.getBoundingClientRect().top
  let element = firstChildBelow(content, top)
  // A block that opens with text has no parts to choose from
  while (element?.firstElementChild?.matches(BLOCKS) && !element.matches('details')) {
    element = firstChildBelow(element, top)
  }
  if (element === null) return null
  const box = element.getBoundingClientRect()
  const above = top - box.top
  return {
    element,
    passed: above > 0 && box.height > 0 ? Math.min(above / box.height, 1) : 0,
    gap: Math.max(-above, 0)
  }
}

function placeOf(preview: HTMLElement, fullWidth: boolean): Place {
  const { scrollTop: top, scrollLeft: left } = preview
  return { top, left, fullWidth, block: top > 0 ? topBlockOf(preview) : null }
}

/** Scroll so that the block is where the reader left it. A block that a new text took out of the page is left alone. */
function showBlock(preview: HTMLElement, { element, passed, gap }: TopBlock): void {
  if (!preview.contains(element)) return
  const box = element.getBoundingClientRect()
  preview.scrollTop += box.top + passed * box.height - gap - preview.getBoundingClientRect().top
}

/**
 * Keeps the scroll place of `previewRef` while its tab is hidden, and the text at the top when the width changes.
 *
 * @returns forgets the kept place: the preview is on its way somewhere else
 */
export function useKeptScroll(previewRef: RefObject<HTMLElement>, isVisible: boolean, fullWidth: boolean): () => void {
  const kept = useRef<Place | null>(null)

  // Before paint, so the reader never sees the top of the document first
  useLayoutEffect(() => {
    const preview = previewRef.current
    if (!isVisible || preview === null) return undefined
    if (kept.current !== null) {
      preview.scrollTop = kept.current.top
      preview.scrollLeft = kept.current.left
      if (kept.current.fullWidth !== fullWidth) {
        if (kept.current.block !== null) showBlock(preview, kept.current.block)
        kept.current = placeOf(preview, fullWidth)
      }
    }
    const onScroll = (): void => {
      // Out of the page there is no place to read: it says 0
      if (preview.isConnected) kept.current = placeOf(preview, fullWidth)
    }
    preview.addEventListener('scroll', onScroll, { passive: true })
    return () => preview.removeEventListener('scroll', onScroll)
  }, [previewRef, isVisible, fullWidth])

  return useCallback(() => {
    kept.current = null
  }, [])
}

/** The preview's scroll: the kept place, the jumps that links in other files ask for, and the place of a renamed file. */
export function usePreviewScroll(
  filePath: string | undefined,
  previewRef: RefObject<HTMLElement>,
  isVisible: boolean,
  fullWidth: boolean
): void {
  const forgetPlace = useKeptScroll(previewRef, isVisible, fullWidth)
  useHeadingJumps(filePath, previewRef, forgetPlace)
  useScrollHandover(filePath, previewRef, isVisible)
}
