// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A table in a Word export has lines (DT-075). Runs the real library, which docx-convert.process.test.ts mocks for
 * its whole module, and reads the document XML of the file it makes.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { unzip } from '../../utils/zipArchive'
import { runConversion } from './docx-convert.process'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'erfana-docx-table-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

async function documentXml(html: string): Promise<string> {
  const file = path.join(dir, 'out.docx')
  await writeFile(file, await runConversion(html))
  await unzip(file, path.join(dir, 'out'))
  return readFile(path.join(dir, 'out', 'word', 'document.xml'), 'utf8')
}

const SIDES = ['top', 'bottom', 'left', 'right']

/** The line on each side that a borders element names: its style, its width in eighths of a point and its colour. */
function linesOf(borders: string): string[] {
  return SIDES.map((side) => {
    const tag = new RegExp(`<w:${side}\\b[^>]*>`).exec(borders)?.[0] ?? ''
    return ['val', 'sz', 'color'].map((name) => new RegExp(`w:${name}="([^"]*)"`).exec(tag)?.[1] ?? 'none').join(' ')
  })
}

describe('docx-convert.process – a table', () => {
  // Regression: without `borderOptions` the library writes no border at all, because it ignores the stylesheet
  it('has a thin grey line around it and around each of its cells', async () => {
    const xml = await documentXml('<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table>')
    const thinGrey = SIDES.map(() => 'single 6 CCCCCC')
    expect((xml.match(/<w:tblBorders>.*?<\/w:tblBorders>/gs) ?? []).map(linesOf)).toEqual([thinGrey])
    expect((xml.match(/<w:tcBorders>.*?<\/w:tcBorders>/gs) ?? []).map(linesOf)).toEqual([thinGrey, thinGrey, thinGrey, thinGrey])
  })
})
