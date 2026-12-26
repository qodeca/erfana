// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { DragScroll, findScroll, type DragStart } from './dragScroll.logic'

const HEIGHT = 8
/** A program's screen: a title, eight lines of a longer text from `top` on, a gap and a status row. */
const screen = (top: number, { status = 'ready', line = (n: number) => `line ${n}` } = {}): string[] => [
  'My program', ...Array.from({ length: HEIGHT }, (_, i) => line(top + i)), '', status
]
const lines = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}`)

/** Every row changes when it scrolls by one, and each way looks the same. */
const alternating = (n: number): string => (n % 2 === 0 ? 'a' : 'b')

/** The text of a drag from a cell of the first screen, over the later ones, to a cell of the last. */
function drag(screens: string[][], from: [row: number, col: number], to: [row: number, col: number]): string | null {
  const [first] = screens
  const start: DragStart = { row: from[0], col: from[1], head: first[from[0]].slice(0, from[1] + 1), tail: first[from[0]].slice(from[1]) }
  const scroll = new DragScroll(first)
  screens.slice(1).forEach((rows) => scroll.see(rows))
  return scroll.text(start, { row: to[0], col: to[1] }, (row, a, b) => screens.at(-1)![row].slice(a, b))
}

describe('findScroll', () => {
  it.each([1, 3, -1, -3])('finds the block that moved by %i, without the rows around it', (by) => {
    expect(findScroll(screen(10), screen(10 + by))).toEqual({ by, top: 1, bottom: HEIGHT })
  })

  it.each([
    ['nothing changed', screen(0), screen(0)],
    ['only the status row changed', screen(0), screen(0, { status: 'busy' })],
    ['the whole text is another one', screen(0), screen(100)],
    ['too few rows are left to compare', screen(0), screen(HEIGHT - 2)],
    ['the text repeats, so it fits a scroll up and one down', screen(0, { line: alternating }), screen(1, { line: alternating })],
    ['the upper half is drawn, the lower not yet', screen(0), [...screen(1).slice(0, 5), ...screen(0).slice(5)]]
  ])('finds none when %s', (_name, before, after) => {
    expect(findScroll(before, after)).toBeNull()
  })
})

describe('DragScroll', () => {
  it('gives every row of a drag past the lower edge, first and last cut at the drag', () => {
    expect(drag([0, 1, 2, 5, 8, 11, 14].map((top) => screen(top)), [2, 5], [HEIGHT, 3])).toBe(
      ['1', ...lines(2, 20), 'line'].join('\n')
    )
  })

  it('gives every row of a drag past the upper edge', () => {
    expect(drag([20, 18, 15, 13].map((top) => screen(top)), [6, 3], [1, 5])).toBe(['13', ...lines(14, 24), 'line'].join('\n'))
  })

  it('ends at the last scrolling row when the drag ends below it', () => {
    expect(drag([0, 2, 4].map((top) => screen(top)), [1, 0], [HEIGHT + 2, 1])).toBe(lines(0, 11).join('\n'))
  })

  it('goes back over rows it already passed', () => {
    expect(drag([0, 2, 4, 3, 1].map((top) => screen(top)), [1, 0], [4, 5])).toBe(lines(0, 4).join('\n'))
  })

  it('keeps blank lines, and is not disturbed by a changing status row', () => {
    const line = (n: number): string => (n % 4 === 3 ? '' : `line ${n}`)
    const screens = [0, 1, 2, 3, 4, 5, 6].map((top) => screen(top, { line, status: `${top} s` }))
    expect(drag(screens, [1, 0], [HEIGHT, 6])).toBe(Array.from({ length: 14 }, (_, n) => line(n)).join('\n'))
  })

  it('takes a scroll that is drawn in two steps once', () => {
    const half = [...screen(3).slice(0, 5), ...screen(2).slice(5)]
    expect(drag([screen(0), screen(2), half, screen(3)], [1, 0], [HEIGHT, 6])).toBe(lines(0, 10).join('\n'))
  })

  it.each([
    ['the text repeats', [screen(0, { line: alternating }), screen(1, { line: alternating })]],
    ['nothing scrolled', [screen(0), screen(0, { status: 'busy' })]],
    ['the text came back to its place', [screen(0), screen(2), screen(0)]],
    ['a jump left no row in common', [screen(0), screen(2), screen(50)]],
    ['it jumped and then scrolled on', [screen(0), screen(2), screen(50), screen(51)]],
    ['the terminal changed its size', [screen(0), screen(2), screen(2).slice(1)]]
  ])('answers null when %s', (_name, screens) => {
    expect(drag(screens, [1, 0], [5, 3])).toBeNull()
  })

  it.each([
    ['a jump left no row in common', [screen(0), screen(50)], true],
    ['it scrolled, and then jumped', [screen(0), screen(2), screen(50)], true],
    ['only the status row changed', [screen(0), screen(0, { status: 'busy' })], false],
    ['the text came back to its place', [screen(0), screen(2), screen(0)], false]
  ])('knows whether rows are missing when %s', (_name, screens, missing) => {
    const scroll = new DragScroll(screens[0])
    screens.slice(1).forEach((rows) => scroll.see(rows))
    expect(scroll.missesRows(1, screens.at(-1)![1])).toBe(missing)
  })

  it('answers null when the drag began in the frame', () => {
    expect(drag([screen(0), screen(2)], [0, 0], [5, 3])).toBeNull()
  })

  it('answers null when two blocks scroll: it cannot tell which one the drag is in', () => {
    const two = (a: number, b: number): string[] => [...lines(a, a + 5), '--', ...lines(b, b + 5)]
    expect(drag([two(0, 100), two(1, 100), two(1, 101)], [0, 0], [4, 3])).toBeNull()
  })
})
