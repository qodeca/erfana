// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkEvidence, main, parseEvidence, parsePlanRows, summarise } from './check-release-evidence.mjs'

const PLAN = [
  '## 5. Other',
  '| RG-99 | not in section 6 | – |',
  '## 6. Release evidence checklist (no gates)',
  '',
  '| Row | Evidence | Change from v1 |',
  '|---|---|---|',
  '| RG-1 | Lock names our build | Line fixed to 46 |',
  '| RG-2 | Clean provenance (E3, E8) | – |',
  '| RG-20 | – | Stock-line release first: **removed** (D-02) |',
  '| RG-3 | Build gates | – |',
  '',
  '## 7. Machines',
  '| RG-50 | after the section | – |'
].join('\n')

describe('parsePlanRows', () => {
  it('reads only the § 6 rows, in order, and marks "–" rows removed', () => {
    expect(parsePlanRows(PLAN)).toEqual([
      { id: 'RG-1', evidence: 'Lock names our build', removed: false },
      { id: 'RG-2', evidence: 'Clean provenance (E3, E8)', removed: false },
      { id: 'RG-20', evidence: '–', removed: true },
      { id: 'RG-3', evidence: 'Build gates', removed: false }
    ])
  })
  it('fails when the section or its rows are gone', () => {
    expect(() => parsePlanRows('## 5. x\n| RG-1 | a | b |')).toThrow(/no "## 6\."/)
    expect(() => parsePlanRows('## 6. Release\nno table\n## 7. x')).toThrow(/no RG rows/)
  })
})

describe('parseEvidence', () => {
  it('collects markdown links and bare URLs per row, CRLF too', () => {
    const ev = parseEvidence('| RG-1 | [lock](../../electron-engine.lock.json) and https://example.test/run/1 | n |\r\n| RG-2 |  | |\r\n| RG-1 | [more](a.md#x) | |')
    expect(ev.get('RG-1')).toEqual(['../../electron-engine.lock.json', 'https://example.test/run/1', 'a.md#x'])
    expect(ev.get('RG-2')).toEqual([])
  })
})

describe('checkEvidence', () => {
  const plan = parsePlanRows(PLAN)
  it('gives linked, missing, removed, broken and unknown', () => {
    const ev = parseEvidence([
      '| RG-1 | [ok](ok.md#part) https://example.test/x | |',
      '| RG-2 | [gone](gone.md) | |',
      '| RG-77 | [x](ok.md) | |'
    ].join('\n'))
    const results = checkEvidence(plan, ev, (p) => p === 'ok.md')
    expect(results.map((r) => [r.id, r.status])).toEqual([
      ['RG-1', 'linked'], ['RG-2', 'broken'], ['RG-20', 'removed'], ['RG-3', 'missing'], ['RG-77', 'unknown']
    ])
    expect(results[1].broken).toEqual(['gone.md'])
    expect(summarise(results)).toEqual({ linked: 1, missing: 1, removed: 1, broken: 1, unknown: 1 })
  })
})

describe('main', () => {
  let root
  afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }) })
  const setup = (evidence) => {
    root = mkdtempSync(path.join(tmpdir(), 'rg-evidence-'))
    mkdirSync(path.join(root, 'docs/engine'), { recursive: true })
    writeFileSync(path.join(root, 'docs/engine/PLAN.md'), PLAN)
    writeFileSync(path.join(root, 'docs/engine/proof.md'), 'proof')
    if (evidence !== undefined) writeFileSync(path.join(root, 'docs/engine/release-evidence.md'), evidence)
    const lines = []
    return { lines, out: { log: (l) => lines.push(l) } }
  }
  it('lists every row and exits 0 while rows are only missing; --strict exits 1', () => {
    const { lines, out } = setup('| RG-1 | [p](proof.md) | |')
    expect(main([], root, out)).toBe(0)
    expect(lines[0]).toMatch(/^RG-1\s+linked\s+proof\.md$/)
    expect(lines.at(-1)).toBe('\n4 rows: 1 linked, 2 missing, 1 removed, 0 broken, 0 unknown')
    expect(main(['--strict'], root, { log: () => {} })).toBe(1)
  })
  it('exits 1 on a broken link or an unknown row, and treats a missing evidence file as all missing', () => {
    expect(main([], setup('| RG-1 | [p](nope.md) | |').root ?? root, { log: () => {} })).toBe(1)
    rmSync(root, { recursive: true, force: true })
    expect(main([], setup('| RG-9 | [p](proof.md) | |').root ?? root, { log: () => {} })).toBe(1)
    rmSync(root, { recursive: true, force: true })
    const { lines, out } = setup(undefined)
    expect(main([], root, out)).toBe(0)
    expect(lines.at(-1)).toMatch(/0 linked, 3 missing, 1 removed/)
  })
})
