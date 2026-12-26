// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The text a terminal row belongs to: the row itself, the rows xterm wrapped it
 * over, and the rows a program broke it over.
 *
 * @module terminalRowText
 */
import type { IBuffer } from '@xterm/xterm'
import { findCliWrapGroup, findPathWrapGroup, type CliWrapGroup, type JoinSegment } from '../utils/cliWrapJoin.logic'
import type { ProbeText } from '../utils/pathProbe.logic'
import { findCellWrapGroups, splitCells, type TableCell } from '../utils/tableCellJoin.logic'

export interface RowText {
  /** The logical line */
  readonly text: string
  /** Where each part of `text` stands in the buffer */
  readonly segments: readonly JoinSegment[]
  /** Rows of one table cell, joined: a path here is linked in its cell only */
  readonly cellProbes: readonly ProbeText[]
  /** Where else to look for real files, most certain first; the logical line is last */
  readonly probes: readonly ProbeText[]
}

/** The first and last row of the logical line at `index`: xterm marks each continuation with `isWrapped`. */
function wrappedRows(buffer: IBuffer, index: number): { start: number; end: number } {
  let start = index
  while (start > 0 && buffer.getLine(start)?.isWrapped) start--
  let end = index
  while (buffer.getLine(end + 1)?.isWrapped) end++
  return { start, end }
}

/** Reads a row's table cells, once per row. */
function cellReader(buffer: IBuffer): (index: number) => readonly TableCell[] {
  const read = new Map<number, readonly TableCell[]>()
  return (index) => {
    const known = read.get(index)
    if (known) return known
    const line = buffer.getLine(index)
    const cells = line
      ? splitCells(line.translateToString(true), () =>
          Array.from({ length: line.length }, (_, column) => {
            const cell = line.getCell(column)
            return cell?.getWidth() === 0 ? '' : cell?.getChars() || ' '
          })
        )
      : []
    read.set(index, cells)
    return cells
  }
}

const crossing = (group: CliWrapGroup | null): ProbeText[] =>
  group ? [{ text: group.joinedText, segments: group.segments, crossingOnly: true }] : []

/**
 * Read the text around one buffer row.
 *
 * @param buffer - The active buffer
 * @param index - The row, 0-based
 * @returns The text, or null when there is no such row
 */
export function readRowText(buffer: IBuffer, index: number): RowText | null {
  if (!buffer.getLine(index)) return null
  const getLine = (at: number): string | null => buffer.getLine(at)?.translateToString(true) ?? null

  const { start, end } = wrappedRows(buffer, index)
  // Rows broken by the program itself (a line break and an indentation) replace
  // the wrapped ones: such rows are short and xterm does not wrap them too
  const cli = findCliWrapGroup(start, getLine)
  const segments: readonly JoinSegment[] =
    cli?.segments ??
    Array.from({ length: end - start + 1 }, (_, i) => {
      const text = getLine(start + i) ?? ''
      return { text, bufferIndex: start + i, strippedPrefix: 0, originalLength: text.length }
    })
  const text = segments.map((segment) => segment.text).join('')

  const isOneRow = segments.length === 1
  return {
    text,
    segments,
    cellProbes: start === end ? findCellWrapGroups(index, cellReader(buffer)).flatMap(crossing) : [],
    probes: [
      // A path a program broke over rows comes first, so its half never becomes a link
      ...(isOneRow ? ['' as const, ' ' as const].flatMap((joiner) => crossing(findPathWrapGroup(index, getLine, joiner))) : []),
      { text, segments: cli?.segments ?? null, crossingOnly: false }
    ]
  }
}
