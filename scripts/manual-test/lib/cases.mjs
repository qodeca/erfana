// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Reads the case tables of docs/testing/manual/, so that an agent loads only the rows it will run.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const PRIORITIES = [1, 2, 3]
const WHO = new Set(['Agent', 'Person'])
const SYSTEMS = new Set(['any', 'mac', 'win', 'win-arm64', 'linux'])
const ROW = /^\| ([A-Z]+-[SX]\d+\.\d+) \|/
const HEAD = '| Case | P | Who | OS | Steps | Expected |'

/** Splits a table row at each `|` that has no backslash before it. */
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim())

/** The lines of a file. A checkout on Windows ends them with `\r\n`. */
const linesOf = (text) => text.split(/\r?\n/)

/** What is true for a whole chapter: its text from the title to the first scenario, without the contents list. */
export function readHead(dir, file) {
  const text = readFileSync(join(dir, file), 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '')
  return linesOf(text.slice(0, text.search(/^## /m))).filter((l) => !l.startsWith('**Contents:**')).join('\n').trim()
}

/** Every case of the folder, in reading order. */
export function readCases(dir) {
  const out = []
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort()) {
    let scenario = null
    for (const [i, line] of linesOf(readFileSync(join(dir, file), 'utf8')).entries()) {
      const h = line.match(/^## (([A-Z]+-[SX]\d+) .*)$/)
      if (h) scenario = { id: h[2], title: h[1], file, start: '', covers: [] }
      else if (line.startsWith('## ')) scenario = null
      else if (scenario && line.startsWith('**Start:**')) {
        scenario.start = line
        scenario.covers = line.match(/\*\*Covers:\*\*[^*]*/)?.[0].match(/[A-Z]+-\d+/g) ?? []
      }
      const m = line.match(ROW)
      if (!m) continue
      const c = cells(line)
      out.push({
        id: m[1], p: Number(c[1]), who: c[2], os: c[3], steps: c[4], expected: c[5], columns: c.length,
        after: c[4]?.match(/^\*\*After ([A-Z]+-S\d+\.\d+)\.\*\*/)?.[1] ?? null, line: i + 1, raw: line, scenario, file
      })
    }
  }
  return out
}

/** What is wrong with the tables, one text for each fault. An empty list means that a script can use them. */
export function faults(all) {
  const out = []
  const byId = new Map()
  for (const c of all) {
    const at = `${c.file}:${c.line} ${c.id}`
    if (byId.has(c.id)) out.push(`${at}: the ID is used two times`)
    if (c.columns !== 6) out.push(`${at}: ${c.columns} columns, not 6`)
    if (!PRIORITIES.includes(c.p)) out.push(`${at}: priority "${c.p}"`)
    if (!WHO.has(c.who)) out.push(`${at}: Who is "${c.who}"`)
    if (!SYSTEMS.has(c.os)) out.push(`${at}: OS is "${c.os}"`)
    if (!c.scenario || !c.id.startsWith(`${c.scenario.id}.`)) out.push(`${at}: the row is under another scenario`)
    else if (!c.scenario.start) out.push(`${at}: the scenario has no **Start:** line`)
    if (c.after) {
      const need = byId.get(c.after)
      if (!need) out.push(`${at}: needs ${c.after}, which is not above it`)
      else if (need.scenario !== c.scenario) out.push(`${at}: needs ${c.after} of another scenario`)
      else if (c.who === 'Agent' && need.who === 'Person') out.push(`${at}: an Agent case needs the Person case ${c.after}`)
    }
    byId.set(c.id, c)
  }
  return out
}

/** `TREE-S4` means the scenario and all its cases, `TREE` the whole chapter. */
const isNamedBy = (c, id) => c.id === id || c.id.startsWith(`${id}.`) || c.id.startsWith(`${id}-`)

/** Throws for a filter value that fits nothing: "No case fits" would read as "nothing to test". */
export function checkFilters(all, { ids = [], p, who, os, feature } = {}) {
  const oneOf = (option, value, allowed) => {
    if (value !== undefined && !allowed.includes(value)) throw new Error(`${option} "${value}" is not known. Use one of: ${allowed.join(', ')}`)
  }
  oneOf('--p', p, PRIORITIES.map(String))
  oneOf('--who', who, [...WHO])
  oneOf('--os', os, [...SYSTEMS])
  if (feature !== undefined && !all.some((c) => c.scenario.covers.includes(feature))) throw new Error(`no case covers the feature "${feature}". An ID looks like TREE-13`)
  const wrong = ids.filter((id) => !all.some((c) => isNamedBy(c, id)))
  if (wrong.length) throw new Error(`no case ${wrong.join(', ')}. An ID looks like TREE, TREE-S4 or TREE-S4.6`)
}

/** The chosen cases, each with the cases it continues from in front of it. */
export function choose(all, { ids = [], p, who, os, feature, done = new Set() } = {}) {
  const byId = new Map(all.map((c) => [c.id, c]))
  const wanted = (c) =>
    (!ids.length || ids.some((i) => isNamedBy(c, i))) &&
    (!p || c.p <= p) && (!who || c.who === who) && (!os || c.os === 'any' || c.os === os) &&
    (!feature || c.scenario.covers.includes(feature)) && !done.has(c.id)
  const picked = new Map()
  for (const c of all.filter(wanted)) {
    const chain = [c]
    while (chain[0].after) chain.unshift(byId.get(chain[0].after))
    for (const x of chain) if (!picked.has(x.id)) picked.set(x.id, x !== c && !wanted(x))
  }
  return all.filter((c) => picked.has(c.id)).map((c) => ({ ...c, onlyForState: picked.get(c.id) }))
}

/** `head(file)` gives the text to show before the first scenario of each chapter. */
export function print(chosen, head = () => '') {
  const out = []
  let last = null
  for (const c of chosen) {
    if (c.scenario !== last) {
      if (c.file !== last?.file) out.push('', head(c.file))
      out.push('', `## ${c.scenario.title}  (${c.file})`, '', c.scenario.start, '', HEAD, '|---|---|---|---|---|---|')
      last = c.scenario
    }
    // An agent copies commands from here: a bar must look as it does in the shell.
    out.push(c.raw.replaceAll('\\|', '|'))
  }
  const extra = chosen.filter((c) => c.onlyForState).map((c) => c.id)
  out.push('', `${chosen.length - extra.length} case(s).`)
  if (extra.length) out.push(`Run these only to reach the state, and write no result for them: ${extra.join(', ')}`)
  return out.join('\n').trim()
}

/** The IDs that a results file already has. */
export const doneIn = (text) => new Set([...text.matchAll(/^\| ([A-Z]+-[SX]\d+\.\d+) \| (?:PASS|FAIL|KNOWN|NOT RUN)/gm)].map((m) => m[1]))
