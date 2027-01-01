// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The memory of a round. Each action, picture, result and finding is one line in `journal.jsonl`, added at once:
// a round that was cut goes on, and nothing is taken out in silence. A "PASS" without proof is refused here.

import { appendFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fitsHere } from './categories.mjs'
import { isAlive } from './serve.mjs'

export const RESULTS = ['PASS', 'FAIL', 'KNOWN', 'NOT RUN']
export const REASONS = ['needs a person', 'tool', 'timing', 'blocked by', 'no such machine', 'stop rule']
const KINDS = ['fault', 'doubt', 'look']
const SEVERITIES = ['high', 'medium', 'low']
/** A case that is not in the tables: a free session, or a walk that a person asked for. */
const FREE = /^(?:SYS-X\d+|X-[A-Z0-9-]{1,40})$/
/** "It works" says nothing that a second reader can hold against a picture. */
const EMPTY_WORDS = /^(?:it )?(?:all )?(?:ok(?:ay)?|works?|worked|fine|good|correct|passed|pass|as expected|same as expected|as described)(?: (?:fine|well|correctly|as expected))?[.!]?$/i
const LEAST_WORDS = 3
const BATCH = 8

/** The name of a round is one folder: `.` and `..` would write next to the other rounds or above them. */
export function assertRoundName(id) {
  if (!/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error('use letters, digits, points and dashes in the name, and not points only')
}

const journalOf = (round) => join(round, 'journal.jsonl')
export const readJournal = (round) =>
  existsSync(journalOf(round)) ? readFileSync(journalOf(round), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []

const metaFile = (round) => join(round, 'round.json')
export const readMeta = (round) => JSON.parse(readFileSync(metaFile(round), 'utf8'))
export const writeMeta = (round, meta) => writeFileSync(metaFile(round), `${JSON.stringify(meta, null, 2)}\n`)

/** The newest round that `npm run manual -- round` made. */
export function currentRound(rounds) {
  const found = (existsSync(rounds) ? readdirSync(rounds) : [])
    .filter((n) => existsSync(metaFile(join(rounds, n))))
    .map((n) => ({ dir: join(rounds, n), started: readMeta(join(rounds, n)).started }))
    .sort((a, b) => a.started.localeCompare(b.started))
  if (!found.length) throw new Error('there is no round. Start one: npm run manual -- round')
  return found.at(-1).dir
}

export function add(round, entry) {
  const line = { t: new Date().toISOString(), ...entry }
  appendFileSync(journalOf(round), `${JSON.stringify(line)}\n`)
  return line
}

/** The next picture file. The number keeps two looks with one name apart. */
export function nextPicture(round, name) {
  const last = Math.max(0, ...readdirSync(join(round, 'pictures')).map((f) => Number(/^(\d{4})-/.exec(f)?.[1] ?? 0)))
  return `${String(last + 1).padStart(4, '0')}-${name}.png`
}

/** Writes down what a chain does. A picture keeps the actions since the one before it, so a second reader can follow them. */
export function chainLog(round, journal) {
  const sinceLook = []
  for (const e of journal) {
    if (e.kind === 'picture') sinceLook.length = 0
    else if (e.kind === 'action') sinceLook.push(e.text)
  }
  let file = null
  return {
    /** Where the next picture goes. Without a name it is only for the tool. */
    picture(name) {
      if (name === null) return join(round, 'frame.png')
      file = nextPicture(round, name)
      return join(round, 'pictures', file)
    },
    /** Gives the line for the tester. */
    log({ action, name, ok, said }) {
      const taken = ok && file
      file = null
      if (taken && !existsSync(join(round, 'pictures', taken))) throw new Error('the driver wrote no picture. Is the screen locked, or the Remote Desktop window minimized?')
      const note = `${action}${ok ? '' : ` – STOPPED: ${said}`}`
      if (taken) {
        add(round, { kind: 'picture', file: taken, from: name, before: [...sinceLook.splice(0), ...(['hover', 'tip'].includes(name) ? [note] : [])] })
        return `picture  ${taken} – ${join(round, 'pictures', taken)}`
      }
      add(round, { kind: 'action', text: note })
      sinceLook.push(note)
      return `${ok ? 'sent    ' : 'STOPPED '} ${action}${ok && said ? ` – ${said}` : ''}`
    }
  }
}

/** The last word on each case and finding, and the second look that came after it. */
export function summary(journal) {
  const results = new Map()
  const findings = new Map()
  const rulings = new Map()
  // The place in the journal is the mark of an entry: an answer about an older one must not count for it.
  for (const e of journal.map((entry, mark) => ({ ...entry, mark }))) {
    if (e.kind === 'result') {
      results.set(e.case, e)
      rulings.delete(e.case)
    } else if (e.kind === 'finding') {
      findings.set(e.id, e)
      rulings.delete(e.id)
    } else if (e.kind === 'ruling') rulings.set(e.item, e)
  }
  return { results, findings, rulings, pictures: new Map(journal.filter((e) => e.kind === 'picture').map((e) => [e.file, e])) }
}

function needPictures(names, pictures) {
  if (!names?.length) throw new Error('name a picture that shows it: --picture 0007-settings.png')
  const missing = names.filter((n) => !pictures.has(n))
  if (missing.length) throw new Error(`this round has no picture ${missing.join(', ')}. Only "do … look" and "do … screen" make one`)
}

/** Throws unless the entry says enough for a person who was not there. */
export function checkResult(entry, cases, { findings, pictures, rulings, results }, system) {
  const row = cases.find((c) => c.id === entry.case)
  if (!row && !FREE.test(entry.case)) throw new Error(`no case ${entry.case}. A free session is SYS-X1, or a name such as X-NEW-USER`)
  if (!RESULTS.includes(entry.result)) throw new Error(`the result is one of: ${RESULTS.join(', ')}`)
  if (entry.result === 'NOT RUN') {
    if (!REASONS.some((r) => entry.saw?.startsWith(r))) throw new Error(`begin with the reason: ${REASONS.join(', ')}`)
    return
  }
  if (row && !fitsHere(row, system)) throw new Error(`${entry.case} is for another system (${row.os}). Here it can only be: NOT RUN "no such machine"`)
  if (!entry.saw || EMPTY_WORDS.test(entry.saw.trim()) || entry.saw.trim().split(/\s+/).length < LEAST_WORDS) throw new Error('say what stood on the screen, not that it was right')
  // A secret on the screen: the rules want words only.
  const wordsOnly = entry.result === 'FAIL' && findings.get(entry.finding)?.safety && !entry.pictures?.length
  if (!wordsOnly) needPictures(entry.pictures, pictures)
  if (row?.who === 'Person' && !entry.person) throw new Error(`${entry.case} needs a person. With a person who did their part, add --person`)
  if (entry.result === 'KNOWN' && !row?.expected.includes('KNOWN:')) throw new Error(`${entry.case} names no known fault. Write FAIL with a finding`)
  if (entry.result === 'FAIL' && !['fault', 'doubt'].includes(findings.get(entry.finding)?.about)) throw new Error('first save the fault or doubt, then add --finding F01')
  if (entry.result !== 'PASS') return
  if (row && /Shell:/.test(row.steps) && !entry.disk) throw new Error(`${entry.case} has a Shell: step. Say what the command printed: --disk "…"`)
  const open = [...findings.values()].find((f) => f.about !== 'look' && f.cases.includes(entry.case))
  if (open) throw new Error(`${open.id} says that ${entry.case} is wrong. Correct that finding first`)
  const old = rulings.get(entry.case)
  if (old?.ruling === 'not confirmed' && results.get(entry.case)?.pictures.join() === entry.pictures.join()) throw new Error(`the second look did not confirm these pictures of ${entry.case}. Test it again and take new ones`)
}

const TEXTS = ['title', 'start', 'expected', 'why', 'actual', 'harm']

/** A finding is complete when a stranger can repeat it from the text alone. */
export function checkFinding(f, cases, { pictures }) {
  if (!KINDS.includes(f.about)) throw new Error(`about is one of: ${KINDS.join(', ')}`)
  const empty = TEXTS.filter((k) => typeof f[k] !== 'string' || !f[k].trim())
  if (empty.length) throw new Error(`these are missing: ${empty.join(', ')}`)
  if (!Array.isArray(f.steps) || !f.steps.length || f.steps.some((s) => typeof s !== 'string' || !s.trim())) throw new Error('steps is a list, one action each')
  if (!SEVERITIES.includes(f.severity)) throw new Error(`severity is one of: ${SEVERITIES.join(', ')}`)
  if (typeof f.safety !== 'boolean') throw new Error('safety is true or false. True: it can harm a user or their data through a page, a file or a key')
  if (!Number.isInteger(f.seen) || !Number.isInteger(f.tried) || f.seen < 1 || f.tried < f.seen) throw new Error('seen and tried are numbers, such as 2 and 2')
  if (f.about === 'fault' && f.seen < 2 && !f.once) throw new Error('a fault is seen two times from a fresh start. Seen one time it is a doubt, or say in "once" what it deleted, overwrote or showed')
  if (!Array.isArray(f.cases) || f.cases.some((id) => !FREE.test(id) && !cases.some((c) => c.id === id))) throw new Error('cases is a list of case IDs; it can be empty')
  if (!Array.isArray(f.pictures)) throw new Error('pictures is a list')
  if (!f.safety || f.pictures.length) needPictures(f.pictures, pictures)
}

export const nextFinding = (findings) => `F${String(findings.size + 1).padStart(2, '0')}`

/** Results and findings that nobody but the tester has looked at yet. */
export function waiting({ results, findings, rulings }) {
  const items = [...findings.values()].map((f) => ({ item: f.id, entry: f }))
  for (const r of results.values()) if (r.result !== 'NOT RUN') items.push({ item: r.case, entry: r })
  // Without a picture there is nothing to look at.
  return items.filter((i) => !rulings.has(i.item) && i.entry.pictures.length)
}

/** The next items for the second reader. For a PASS of a written case the tester's own words stay out: they would lead the reader. */
export function nextLook(state, cases, pictureDir, skip = 0) {
  return waiting(state).slice(skip, skip + BATCH).map(({ item, entry }) => {
    const pictures = entry.pictures.map((file) => ({ file: join(pictureDir, file), doneBefore: state.pictures.get(file)?.before ?? [] }))
    if (entry.kind === 'finding') {
      const { about, title, start, steps, expected, why, actual, harm, severity, seen, tried } = entry
      return { item, mark: entry.mark, called: about, title, start, steps, expected, why, actual, harm, severity, seen, tried, pictures }
    }
    const row = cases.find((c) => c.id === item)
    return {
      item, mark: entry.mark, called: entry.result, start: row?.scenario.start ?? 'free session', steps: row?.steps ?? entry.saw, expected: row?.expected ?? entry.saw,
      ...(entry.result !== 'PASS' && { saw: entry.saw, finding: entry.finding }), ...(entry.disk && { disk: entry.disk }), pictures
    }
  })
}

/** Throws for an answer that has not the right shape. Gives the answers that are still about the newest entry. */
export function checkRulings(list, state) {
  if (!Array.isArray(list) || !list.length) throw new Error('the answer is a list: [{ "item", "ruling", "why", "also" }]')
  const open = new Map(waiting(state).map((i) => [i.item, i.entry.mark]))
  const twice = list.find((r, i) => list.findIndex((x) => x.item === r.item) !== i)
  if (twice) throw new Error(`${twice.item} is in the list two times`)
  for (const r of list) {
    if (!open.has(r.item)) throw new Error(`${r.item} does not wait for a second look`)
    if (!['confirmed', 'not confirmed'].includes(r.ruling)) throw new Error(`${r.item}: the ruling is "confirmed" or "not confirmed"`)
    if (typeof r.why !== 'string' || !r.why.trim()) throw new Error(`${r.item}: "why" is missing`)
    if (!Number.isInteger(r.mark)) throw new Error(`${r.item}: "mark" is missing. It is the number that stood beside the item`)
  }
  return list.filter((r) => open.get(r.item) === r.mark)
}

/** Writes results.md again from the journal, so that `cases --todo` and a person can read it. */
export function writeResults(round, results) {
  const file = join(round, 'results.md')
  const cell = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replaceAll('|', '\\|')
  const head = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : ['# Results', '', '| Case | Result | What I saw |', '|---|---|---|']
  const top = head.slice(0, head.findIndex((l) => l.startsWith('|---')) + 1)
  const rows = [...results.values()].map((r) => `| ${r.case} | ${r.result} | ${cell([r.saw, r.disk && `Disk: ${r.disk}`, r.finding, ...(r.pictures ?? []).map((p) => `pictures/${p}`)].filter(Boolean).join(' – '))} |`)
  writeFileSync(file, `${[...top, ...rows].join('\n')}\n`)
}

// The pause holds for every round of this checkout, so a person can use it without knowing the name of the round.
const pauseFile = (rounds) => join(rounds, 'PAUSE')
export const isPaused = (rounds) => existsSync(pauseFile(rounds))
export const pause = (rounds) => writeFileSync(pauseFile(rounds), 'A person wants the mouse. Made by: npm run manual -- pause\n')
export const goOn = (rounds) => rmSync(pauseFile(rounds), { force: true })

/** One mouse: a second chain waits for nobody, it is refused. A lock of a process that is gone does not count. */
export function takeMouse(rounds) {
  const file = join(rounds, 'MOUSE')
  const take = () => writeFileSync(file, String(process.pid), { flag: 'wx' })
  try {
    take()
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const pid = Number(readFileSync(file, 'utf8'))
    if (pid && isAlive(pid)) throw new Error(`another command has the mouse (process ${pid})`, { cause: e })
    rmSync(file, { force: true })
    take()
  }
  return () => rmSync(file, { force: true })
}
