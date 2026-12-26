// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useLayoutEffect, useState, type RefObject } from 'react'

/** A computed length in px; `normal` or empty is 0. */
const px = (length: string): number => parseFloat(length) || 0

/** The rows that fit in `space` px: whole rows only, and never fewer than one. */
export function rowsThatFit(space: number, rowHeight: number, gap: number): number {
  return Math.max(1, Math.floor((space + gap) / (rowHeight + gap)))
}

/**
 * How many rows of a list fit, so that `boxRef` (the list and what is around
 * it) grows in `areaRef` for as long as one more whole row fits. Measured again
 * when either changes size. All rows must have the same height.
 *
 * @param total - Number of rows there are; the list is absent while it is 0
 * @returns The number of rows to show; every row while nothing can be measured
 */
export function useFittingRows(
  areaRef: RefObject<HTMLElement | null>,
  boxRef: RefObject<HTMLElement | null>,
  listRef: RefObject<HTMLElement | null>,
  total: number
): number {
  const [count, setCount] = useState(Infinity)

  useLayoutEffect(() => {
    const area = areaRef.current
    const box = boxRef.current
    if (!area || !box || total === 0) return undefined
    const measure = (): void => {
      const list = listRef.current
      const rowHeight = (list?.firstElementChild as HTMLElement | null | undefined)?.offsetHeight ?? 0
      // A hidden tab has no size: keep the last good count
      if (!list || rowHeight === 0) return
      const { paddingTop, paddingBottom } = getComputedStyle(area)
      const inner = area.clientHeight - px(paddingTop) - px(paddingBottom)
      const space = inner - (box.offsetHeight - list.offsetHeight)
      setCount(rowsThatFit(space, rowHeight, px(getComputedStyle(list).rowGap)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(box)
    return () => observer.disconnect()
  }, [areaRef, boxRef, listRef, total])

  return Math.min(count, total)
}
