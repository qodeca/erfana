// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What `PickSelected` (`pickSelected.ts`) is given, and the small shapes it
 * works with – kept apart so that file stays within the line limit.
 */
import type { Clock } from '../../../../shared/clock'
import type { OutlineBand } from './pickBand'
import type { PickNode, PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import type { Box, Point } from './pickGeometry'
import type { PickPageMark } from './pickPageMark'
import type { PickSelection } from './pickSelection'

/** How far the page's box of an element may be from the engine's (CSS px) and still be the same element. */
const SAME_SIZE_PX = 1

/** An element and where the pointer chose it (as a capture records it). */
export interface SelectedTarget {
  readonly node: PickNode
  readonly viewPoint: Point
}

export interface PickSelectedDeps {
  readonly reader: PickReader
  readonly frames: PickFrames
  /** The outline's surface, which draws the selected element's line and the bubble; without one nothing is selected. */
  readonly band: Pick<OutlineBand, 'available' | 'bubble' | 'mark'> | null | undefined
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  /** Read the page's pan and pinch again before the band places a box. */
  readonly refreshViewport: () => Promise<unknown>
  /** The outline's line colour now (`#rrggbb`): the product's, a test's, or the system highlight in forced colours. */
  readonly line: () => string
  /** Whether the page may be read now: Select mode on, and no capture taken or held (the page may be paused under one). */
  readonly live: () => boolean
  /** Draws the mark inside the page, where it scrolls with the content (`pickPageMark.ts`); absent: always on the band. */
  readonly pageMark?: Pick<PickPageMark, 'show' | 'read' | 'hover' | 'conceal' | 'remove'>
  /** View DIP per page CSS px now (zoom, fit and pinch): the in-page mark keeps its DIP sizes at it. Absent: 1. */
  readonly scale?: () => number
  /** The outlined (hovered or refined) element, or null. */
  readonly outlined: () => SelectedTarget | null
  /** The element at a page view point (DIP), or null; never rejects. */
  readonly hitAt: (point: Point) => Promise<SelectedTarget | null>
  /** A layout-viewport box (CSS px) in page view DIP. */
  readonly toView: (box: Box) => Box
  /** The page view's top-left on the screen (DIP), or null while hidden. */
  readonly viewOrigin: () => Point | null
  /** The page's selected words. */
  readonly selection: Pick<PickSelection, 'arm' | 'clear'>
  /** An element was selected and its mark is drawn: the pick holds the page for it (owner decision D9, `pickSelectHold.ts`). */
  readonly drawn?: () => void
  /** No element is selected any more (Esc, selected words, Select mode off, a navigation): the page is let go. */
  readonly released?: () => void
}

export interface SelectedElement extends SelectedTarget {
  /** Its border box in the top-level viewport (CSS px); null before the first read, or when it has none. */
  box: Box | null
}

/** Idle reads on the band between tries to draw the mark in the page again (a page that was busy answers later). */
export const PAGE_RETRY_READS = 10

export const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)

export const sameSize = (a: Box, b: Box): boolean => Math.abs(a.width - b.width) <= SAME_SIZE_PX && Math.abs(a.height - b.height) <= SAME_SIZE_PX
