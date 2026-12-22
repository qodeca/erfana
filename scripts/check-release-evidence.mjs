// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Release evidence checker (engine plan T11).
//
// The engine plan's release checklist (docs/engine/PLAN.md § 6, rows RG-1…RG-23)
// is proof the owner looks at before publishing – not a gate. This script lists
// every row with its evidence link from docs/engine/release-evidence.md, or
// "missing", so nothing is skipped by accident.
//
//   linked   – the evidence file links one or more proofs for the row
//   missing  – no link yet
//   removed  – the plan marks the row removed (its Evidence cell is "–")
//   broken   – a linked repo file does not exist
//   unknown  – the evidence file names a row the plan does not have
//
// Exit 1 on broken or unknown rows (the evidence file is wrong), 0 otherwise.
// `--strict` also exits 1 while any row is missing.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PLAN = 'docs/engine/PLAN.md'
export const EVIDENCE = 'docs/engine/release-evidence.md'

const ROW = /^\|\s*(RG-\d+)\s*\|(.*)$/

/** Splits the rest of a table row into trimmed cells (the trailing pipe ends the last cell). */
function cells(rest) {
  return rest.split('|').slice(0, -1).map((c) => c.trim())
}

/** The RG rows of PLAN.md § 6: `{ id, evidence, removed }` in plan order. */
export function parsePlanRows(planText) {
  const lines = planText.split(/\r?\n/)
  const start = lines.findIndex((l) => /^## 6\.\s/.test(l))
  if (start < 0) throw new Error(`${PLAN}: no "## 6." release evidence section`)
  const rows = []
  for (const line of lines.slice(start + 1)) {
    if (/^## /.test(line)) break
    const m = ROW.exec(line)
    if (!m) continue
    const [evidence = ''] = cells(m[2])
    rows.push({ id: m[1], evidence, removed: evidence === '–' || evidence === '-' })
  }
  if (rows.length === 0) throw new Error(`${PLAN}: § 6 has no RG rows`)
  return rows
}

/** The evidence file's rows: id → list of link targets (markdown links and bare URLs). */
export function parseEvidence(evidenceText) {
  const byId = new Map()
  for (const line of evidenceText.split(/\r?\n/)) {
    const m = ROW.exec(line)
    if (!m) continue
    const [proof = ''] = cells(m[2])
    const links = [...proof.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map((x) => x[1])
    const bare = proof.replace(/\[[^\]]*\]\([^)]*\)/g, '').match(/https?:\/\/\S+/g) ?? []
    byId.set(m[1], [...(byId.get(m[1]) ?? []), ...links, ...bare])
  }
  return byId
}

/**
 * One result per plan row, plus one per evidence row the plan does not have.
 * `fileExists(target)` decides whether a repo link (relative to the evidence file) exists.
 */
export function checkEvidence(planRows, evidence, fileExists) {
  const results = planRows.map((row) => {
    if (row.removed) return { id: row.id, status: 'removed', links: [], text: row.evidence }
    const links = evidence.get(row.id) ?? []
    if (links.length === 0) return { id: row.id, status: 'missing', links, text: row.evidence }
    const broken = links.filter((l) => !/^https?:\/\//.test(l) && !fileExists(l.split('#')[0]))
    return { id: row.id, status: broken.length ? 'broken' : 'linked', links, broken, text: row.evidence }
  })
  const known = new Set(planRows.map((r) => r.id))
  for (const id of evidence.keys()) {
    if (!known.has(id)) results.push({ id, status: 'unknown', links: evidence.get(id), text: '' })
  }
  return results
}

export function summarise(results) {
  const count = (s) => results.filter((r) => r.status === s).length
  return { linked: count('linked'), missing: count('missing'), removed: count('removed'), broken: count('broken'), unknown: count('unknown') }
}

export function main(argv = process.argv.slice(2), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = console) {
  const strict = argv.includes('--strict')
  const planRows = parsePlanRows(readFileSync(path.join(root, PLAN), 'utf8'))
  const evidencePath = path.join(root, EVIDENCE)
  const evidence = existsSync(evidencePath) ? parseEvidence(readFileSync(evidencePath, 'utf8')) : new Map()
  const base = path.dirname(evidencePath)
  const results = checkEvidence(planRows, evidence, (target) => existsSync(path.resolve(base, target)))
  for (const r of results) {
    const detail = r.status === 'linked' ? r.links.join(', ')
      : r.status === 'broken' ? `broken: ${r.broken.join(', ')}`
      : r.text
    out.log(`${r.id.padEnd(6)} ${r.status.padEnd(8)} ${detail}`)
  }
  const s = summarise(results)
  out.log(`\n${planRows.length} rows: ${s.linked} linked, ${s.missing} missing, ${s.removed} removed, ${s.broken} broken, ${s.unknown} unknown`)
  if (s.broken || s.unknown) return 1
  if (strict && s.missing) return 1
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main()
}
