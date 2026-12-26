// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { findCellWrapGroups, spanInRow, splitCells, type TableCell } from './tableCellJoin.logic'

/** One character per column. */
const cellsOf = (text: string): TableCell[] => splitCells(text, () => [...text])
const groups = (rows: string[], index: number): string[] =>
  findCellWrapGroups(index, (i) => cellsOf(rows[i] ?? '')).map((group) => group.joinedText)

describe('splitCells', () => {
  it('gives each cell its borders, text and columns', () => {
    expect(cellsOf('│ab ┃ c│')).toEqual([
      { left: 0, right: 4, borders: '│┃', text: 'ab', columns: [1, 2, 3], lastColumns: [1, 2, 3] },
      { left: 4, right: 7, borders: '┃│', text: ' c', columns: [5, 6], lastColumns: [5, 6] }
    ])
  })

  it('counts a wide character as two columns', () => {
    expect(splitCells('|日a|', () => ['|', '日', '', 'a', '|'])[0]).toMatchObject({ text: '日a', columns: [1, 3], lastColumns: [2, 3] })
  })

  it('reads no columns for a row without a border, and finds no cell beside a single one', () => {
    const readColumns = vi.fn(() => [])
    expect(splitCells('plain text', readColumns)).toEqual([])
    expect(readColumns).not.toHaveBeenCalled()
    expect(cellsOf('a | b')).toEqual([])
  })
})

describe('findCellWrapGroups', () => {
  it('joins a cell with the same cell of its neighbours, directly and with a space', () => {
    const rows = ['│ x │ a/b- │', '│   │ c.md │']
    expect(groups(rows, 0)).toEqual([' a/b-c.md', ' a/b- c.md'])
    expect(groups(rows, 1)).toEqual(groups(rows, 0))
  })

  it('finds nothing for a row outside a table or alone in it', () => {
    expect(groups(['a/b-', 'c.md'], 0)).toEqual([])
    expect(groups(['│ a/b- │'], 0)).toEqual([])
  })
})

describe('spanInRow', () => {
  const segments = [
    { text: ' a/b ', bufferIndex: 4, strippedPrefix: 0, originalLength: 4 },
    { text: 'c.md x', bufferIndex: 5, strippedPrefix: 1, originalLength: 7 }
  ]
  it('cuts a span to one row, without the space that stands for the break', () => {
    expect(spanInRow(' a/b c.md x', 1, 9, segments, 4)).toEqual({ startIndex: 1, endIndex: 4 })
    expect(spanInRow(' a/b c.md x', 1, 9, segments, 5)).toEqual({ startIndex: 5, endIndex: 9 })
  })
  it('is null in a row the span does not reach', () => {
    expect(spanInRow(' a/b c.md x', 1, 4, segments, 5)).toBeNull()
    expect(spanInRow(' a/b c.md x', 1, 4, segments, 9)).toBeNull()
  })
})
