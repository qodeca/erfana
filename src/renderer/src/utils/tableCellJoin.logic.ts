// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Paths a program broke inside a table cell.
 *
 * In a table the rest of the path is not at the start of the next row but in the
 * same cell of it, between the same borders. Each cell is read as a small screen
 * of its own, so the rules for broken rows ({@link findPathWrapGroup}) apply. It
 * knows no program's table style, only the characters vertical borders are drawn
 * with; the caller keeps only a path that names a real file.
 *
 * @module tableCellJoin.logic
 */
import { findPathWrapGroup, type CliWrapGroup, type JoinSegment } from './cliWrapJoin.logic'

/** Light, heavy, double, dashed and ASCII vertical borders. */
const BORDER = /[│┃║╎╏┆┇┊┋▏▕|]/

/** What stands between two neighbouring borders of one row. */
export interface TableCell extends TextColumns {
  /** Columns of the borders, 0-based */
  readonly left: number
  readonly right: number
  /** The two border characters */
  readonly borders: string
  /** The content, without the space at its end */
  readonly text: string
}

/** Where the characters of a text stand in their row; a character may be several UTF-16 units. */
export interface TextColumns {
  /** The first column of each unit */
  readonly columns: readonly number[]
  /** The last column of each unit */
  readonly lastColumns: readonly number[]
}

/**
 * The columns of the text that these columns hold.
 *
 * @param characters - The character in each column, '' behind a wide one
 * @param offset - The column of the first one
 */
export function columnsOf(characters: readonly string[], offset = 0): TextColumns {
  const columns: number[] = []
  const lastColumns: number[] = []
  characters.forEach((character, at) => {
    const last = characters[at + 1] === '' ? at + 1 : at
    for (let unit = 0; unit < character.length; unit++) {
      columns.push(offset + at)
      lastColumns.push(offset + last)
    }
  })
  return { columns, lastColumns }
}

/**
 * The table cells of a row; none when fewer than two borders stand in it.
 *
 * @param text - The row's text
 * @param readColumns - Reads the character in each column ('' behind a wide one); only called for a row with a border
 */
export function splitCells(text: string, readColumns: () => readonly string[]): TableCell[] {
  if (!BORDER.test(text)) return []
  const characters = readColumns()
  const borders = characters.flatMap((character, column) => (BORDER.test(character) ? [column] : []))
  return borders.slice(1).map((right, i) => {
    const left = borders[i]
    const inside = characters.slice(left + 1, right)
    return {
      left,
      right,
      borders: characters[left] + characters[right],
      text: inside.join('').trimEnd(),
      ...columnsOf(inside, left + 1)
    }
  })
}

/**
 * For each cell of a row, its text joined with the same cell of the rows around
 * it, where a path may go on: once joined directly and once with a space.
 *
 * @param rowIndex - The row, 0-based
 * @param getCells - Reads the cells of a row; empty when it has none
 */
export function findCellWrapGroups(rowIndex: number, getCells: (index: number) => readonly TableCell[]): CliWrapGroup[] {
  return getCells(rowIndex).flatMap((cell) => {
    const inRow = (index: number): TableCell | undefined =>
      getCells(index).find(({ left, right, borders }) => left === cell.left && right === cell.right && borders === cell.borders)
    return (['', ' '] as const).flatMap((joiner) => {
      const group = findPathWrapGroup(rowIndex, (index) => inRow(index)?.text ?? null, joiner)
      if (!group) return []
      const segments = group.segments.map((segment) => ({
        ...segment,
        columns: inRow(segment.bufferIndex)?.columns.slice(segment.strippedPrefix),
        lastColumns: inRow(segment.bufferIndex)?.lastColumns.slice(segment.strippedPrefix)
      }))
      return [{ ...group, segments }]
    })
  })
}

/**
 * The part of `[startIndex, endIndex)` of a joined text that stands in one row.
 *
 * @returns Its span in the joined text, end excluded, or null when it is not in that row
 */
export function spanInRow(
  text: string,
  startIndex: number,
  endIndex: number,
  segments: readonly JoinSegment[],
  bufferIndex: number
): { startIndex: number; endIndex: number } | null {
  let at = 0
  for (const segment of segments) {
    const start = Math.max(startIndex, at)
    at += segment.text.length
    if (segment.bufferIndex !== bufferIndex) continue
    // Without the space that stands for the row break
    const part = text.slice(start, Math.min(endIndex, at)).trimEnd()
    return part ? { startIndex: start, endIndex: start + part.length } : null
  }
  return null
}
