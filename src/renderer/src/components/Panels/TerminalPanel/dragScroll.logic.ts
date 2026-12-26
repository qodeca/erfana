// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What scrolled by while the user dragged over a program that owns the mouse.
 *
 * Such a program redraws the screen itself, so nothing goes to xterm's
 * scrollback and rows that leave the screen are gone. This compares the screen
 * before and after each redraw: when a block of rows moved up or down as a
 * whole, it keeps the rows and counts how far they moved. It never guesses: a
 * redraw it cannot explain makes {@link DragScroll.text} answer null.
 *
 * @module TerminalPanel/dragScroll.logic
 */

/** A block of rows (first and last included) that moved; `by` > 0 is up, towards later text. */
export interface Scroll {
  readonly by: number
  readonly top: number
  readonly bottom: number
}

/** Rows with text that must be seen moving; fewer may be a coincidence. */
const MIN_MOVED_ROWS = 3
/** One changed row in this many is a clock or a spinner, not an unseen scroll. */
const STILL_RATIO = 4
/** Bound on the rows one drag keeps. */
const MAX_KEPT_ROWS = 20_000

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(to - from + 1, 0) }, (_, i) => from + i)

/** The longest block that stands `by` rows further in `before`, by the rows with text that really changed place. */
function movedBlock(before: readonly string[], after: readonly string[], by: number): Scroll & { moved: number } {
  let best = { by, top: 0, bottom: -1, moved: 0 }
  let run = { ...best }
  for (let y = 0; y < after.length; y++) {
    if (before[y + by] !== after[y]) {
      run = { by, top: y + 1, bottom: y, moved: 0 }
      continue
    }
    run = { ...run, bottom: y, moved: run.moved + (after[y] !== '' && after[y] !== before[y] ? 1 : 0) }
    if (run.moved > best.moved) best = run
  }
  return best
}

/**
 * How the screen scrolled between two redraws.
 *
 * @returns The scroll, or null when there was none, it is not certain, or only a part of it is drawn yet
 */
export function findScroll(before: readonly string[], after: readonly string[]): Scroll | null {
  const last = after.length - 1
  const [best, second] = range(1, last)
    .flatMap((by) => [movedBlock(before, after, by), movedBlock(before, after, -by)])
    .sort((a, b) => b.moved - a.moved)
  // Text that repeats fits more than one distance
  if (!best || best.moved < MIN_MOVED_ROWS || second.moved * 2 > best.moved) return null

  const { by } = best
  const unchanged = (y: number): boolean => before[y] === after[y]
  // The rows that came into view. The old text still there: the redraw is not finished
  const entered = by > 0 ? range(best.bottom + 1, best.bottom + by) : range(best.top + by, best.top - 1)
  if (entered.every(unchanged) && entered.some((y) => after[y] !== '')) return null

  // A row at the edge that did not change may belong to the frame around the block
  let top = Math.min(best.top, best.top + by)
  let bottom = Math.max(best.bottom, best.bottom + by)
  while (unchanged(top)) top++
  while (unchanged(bottom)) bottom--
  return { by, top, bottom }
}

/** Where a drag began: its cell, and its row's text on both sides of it, the cell included. */
export interface DragStart {
  readonly row: number
  readonly col: number
  readonly head: string
  readonly tail: string
}

/** Follows the screen during one drag. */
export class DragScroll {
  /** The last screen that was understood */
  private screen: readonly string[]
  /** How far the text has moved up since the drag began */
  private offset = 0
  /** The rows that scroll; the rest is a frame that stays */
  private block: { top: number; bottom: number } | null = null
  /** Rows by their place in the text: the row they had on the first screen */
  private readonly kept = new Map<number, string>()
  private lost = false
  private settled = true

  constructor(private readonly first: readonly string[]) {
    this.screen = first
  }

  /** Take in the screen after a redraw. */
  see(rows: readonly string[]): void {
    if (this.lost) return
    if (rows.length !== this.first.length || this.kept.size > MAX_KEPT_ROWS) {
      this.lost = true
      return
    }
    const scroll = findScroll(this.screen, rows)
    if (!scroll) {
      // Compared again with the next redraw, so a half-drawn screen does no harm
      this.settled = this.isStill(rows)
      return
    }
    if (!this.isSameBlock(scroll)) {
      this.lost = true
      return
    }
    this.block = {
      top: Math.min(scroll.top, this.block?.top ?? scroll.top),
      bottom: Math.max(scroll.bottom, this.block?.bottom ?? scroll.bottom)
    }
    this.keep(this.block)
    this.screen = rows
    this.offset += scroll.by
    this.keep(this.block)
    this.settled = true
  }

  /**
   * The text from the start of the drag to its end, rows that scrolled away included.
   *
   * @param start - Where the drag began
   * @param end - The cell it ended on
   * @param readRow - Reads the current screen's row between two columns, the second one excluded
   * @returns The text, or null when nothing scrolled or the scroll was not understood
   */
  text(start: DragStart, end: { row: number; col: number }, readRow: (row: number, from: number, to?: number) => string): string | null {
    const { block, offset } = this
    if (this.lost || !this.settled || !block || offset === 0) return null
    if (start.row < block.top || start.row > block.bottom) return null

    // Below or above the block the program selects to its last or first row
    let { row, col } = end
    if (row > block.bottom) [row, col] = [block.bottom, Infinity]
    if (row < block.top) [row, col] = [block.top, 0]
    const toEnd = col === Infinity ? undefined : col + 1

    const at = row + offset
    if (at === start.row) {
      return col < start.col ? readRow(row, col, start.col + 1) : readRow(row, start.col, toEnd)
    }
    const between = range(Math.min(at, start.row) + 1, Math.max(at, start.row) - 1).map((place) => this.rowAt(place, block))
    if (!between.every((text) => text !== undefined)) return null
    const rows = at > start.row ? [start.tail, ...between, readRow(row, 0, toEnd)] : [readRow(row, col), ...between, start.head]
    return rows.join('\n')
  }

  /**
   * Whether the drag covers rows that are gone, when {@link text} answered null:
   * the text moved and was not followed. A row that still stands where the drag
   * began means that only the rest of the screen changed.
   *
   * @param row - The row the drag began on
   * @param now - The text in that row now
   */
  missesRows(row: number, now: string): boolean {
    return this.offset !== 0 || ((this.lost || !this.settled) && now !== this.first[row])
  }

  private rowAt(place: number, { top, bottom }: { top: number; bottom: number }): string | undefined {
    return this.kept.get(place) ?? (place >= top && place <= bottom ? this.first[place] : undefined)
  }

  private keep({ top, bottom }: { top: number; bottom: number }): void {
    for (const y of range(top, bottom)) this.kept.set(y + this.offset, this.screen[y])
  }

  /** A second block elsewhere means two panes, or one scroll drawn in halves. */
  private isSameBlock({ top, bottom }: Scroll): boolean {
    if (!this.block) return true
    const shared = Math.min(bottom, this.block.bottom) - Math.max(top, this.block.top) + 1
    return shared * 2 >= Math.max(bottom - top, this.block.bottom - this.block.top) + 1
  }

  private isStill(rows: readonly string[]): boolean {
    const { top, bottom } = this.block ?? { top: 0, bottom: rows.length - 1 }
    const withText = range(top, bottom).filter((y) => rows[y] !== '' || this.screen[y] !== '')
    return withText.filter((y) => rows[y] !== this.screen[y]).length * STILL_RATIO <= withText.length
  }
}
