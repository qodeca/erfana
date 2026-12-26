// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The file links of one terminal row: reads its text, finds the paths in it and
 * builds a link for each one that leads to a file.
 *
 * @module terminalRowLinks
 */
import type { IBufferRange, ILink, ILinkDecorations, Terminal } from '@xterm/xterm'
import { joinedPosToBuffer, type JoinSegment } from '../utils/cliWrapJoin.logic'
import { createAddressCheck, detectTerminalFiles } from '../utils/fileUrlLinks.logic'
import { findRealFiles, type ProbeText, type RealFile } from '../utils/pathProbe.logic'
import { spanInRow } from '../utils/tableCellJoin.logic'
import { createTerminalFileLink } from './terminalFileLink'
import { findLinkTarget, openLinkTarget, QUESTIONS_PER_TARGET, type LinkActions, type LinkLookup, type LinkTarget } from './terminalLinkTarget'
import { createFileFinder, RowQuestions } from './terminalPathDisk'
import { readRowText } from './terminalRowText'

/** A link found by the file's name: blue underline. */
const SMART_LINK_DECORATIONS: ILinkDecorations = { underline: true, pointerCursor: true }

interface Span {
  readonly startIndex: number
  readonly endIndex: number
}

/** The cells (1-based) a span covers. xterm marks the end cell too, so a range ends ON the last character. */
function toRange({ startIndex, endIndex }: Span, segments: readonly JoinSegment[]): IBufferRange {
  const cell = (pos: number, edge: 'first' | 'last'): IBufferRange['start'] => {
    const { bufferIndex, columnOffset } = joinedPosToBuffer(pos, segments, edge)
    return { x: columnOffset + 1, y: bufferIndex + 1 }
  }
  return { start: cell(startIndex, 'first'), end: cell(endIndex - 1, 'last') }
}

/** Collects links for row `y`, refusing one outside it or over a link already there. */
class RowLinks {
  readonly links: ILink[] = []

  constructor(
    private readonly y: number,
    private readonly cols: number
  ) {}

  isFree({ start, end }: IBufferRange): boolean {
    const order = ({ x, y }: IBufferRange['start']): number => y * this.cols + x
    return (
      start.y <= this.y &&
      end.y >= this.y &&
      !this.links.some(({ range }) => order(start) <= order(range.end) && order(range.start) <= order(end))
    )
  }

  addFile({ match, absolutePath }: RealFile, range: IBufferRange, { onFileOpen }: LinkActions): void {
    if (!this.isFree(range)) return
    this.links.push(
      createTerminalFileLink({
        range,
        text: match.fullMatch,
        path: absolutePath,
        open: () => onFileOpen(absolutePath, match.line, match.column)
      })
    )
  }
}

/**
 * What the paths found by their spelling lead to. A path is left out when the
 * row has no question left for it: unasked, its name could lead to another file.
 */
async function findTargets(text: string, lookup: LinkLookup, questions: RowQuestions): Promise<LinkTarget[]> {
  const targets: LinkTarget[] = []
  for (const match of detectTerminalFiles(text)) {
    if (!questions.hasRoomFor(QUESTIONS_PER_TARGET)) break
    const target = await findLinkTarget(match, lookup)
    if (target) targets.push(target)
  }
  return targets
}

/**
 * The links xterm asks for when the pointer is on a row.
 *
 * @param terminal - The terminal
 * @param y - The row, 1-based, as xterm counts
 * @param where - Where to look for the paths
 * @param actions - What a click may call
 */
export async function findRowLinks(
  terminal: Terminal,
  y: number,
  where: Omit<LinkLookup, 'ask'>,
  actions: LinkActions
): Promise<ILink[]> {
  const row = readRowText(terminal.buffer.active, y - 1)
  if (!row) return []

  const questions = new RowQuestions()
  const lookup: LinkLookup = { ...where, ask: questions.ask }
  // First, so that a row full of slashes leaves them their questions
  const targets = await findTargets(row.text, lookup, questions)
  const findFile = createFileFinder(lookup.getCwd, lookup.projectRoot, lookup.ask)
  const findAll = async (probes: readonly ProbeText[]): Promise<RealFile[][]> =>
    Promise.all(
      probes.map(async (probe) => {
        const isInAddress = createAddressCheck(probe.text)
        return (await findRealFiles(probe, findFile)).filter(({ match }) => !isInAddress(match))
      })
    )
  const [inCells, inRows] = await Promise.all([findAll(row.cellProbes), findAll(row.probes)])

  const found = new RowLinks(y, terminal.cols)
  inCells.forEach((files, i) => {
    const { text, segments } = row.cellProbes[i]
    for (const file of files) {
      // xterm fills a range from its first cell to its last, borders and other
      // cells included, so each row gets its own part as a link to the whole path
      const span = segments && spanInRow(text, file.match.startIndex, file.match.endIndex, segments, y - 1)
      if (segments && span) found.addFile(file, toRange(span, segments), actions)
    }
  })
  for (const file of inRows.flat()) found.addFile(file, toRange(file.match, file.segments ?? row.segments), actions)

  for (const target of targets) {
    const { match } = target
    const range = toRange(match, row.segments)
    if (!found.isFree(range)) continue
    found.links.push(
      createTerminalFileLink({
        range,
        text: match.fullMatch, // with an @ in front, as the program shows it
        path: target.searchesOnClick || target.candidates ? null : target.path,
        decorations: target.byName ? SMART_LINK_DECORATIONS : undefined,
        open: () => openLinkTarget(target, lookup.projectRoot, actions)
      })
    )
  }
  return found.links
}
