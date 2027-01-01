// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// The memory of a round. Each action, picture, result and finding is one line in `journal.jsonl`, added at once:
// a round that was cut goes on, and nothing is taken out in silence. A "PASS" without proof is refused here.

import { appendFileSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fitsHere } from './categories.mjs'
import { isAlive } from './serve.mjs'

export const RESULTS = ['PASS', 'FAIL', 'KNOWN', 'NOT RUN']
export const REASONS = ['needs a person', 'tool', 'timing', 'blocked by', 'no such machine', 'stop rule', 'resize', 'saved key', 'no speech file']
const KINDS = ['fault', 'doubt', 'look']
const SEVERITIES = ['high', 'medium', 'low']
/** A case that is not in the tables: a free session, or a walk that a person asked for. */
const FREE = /^(?:SYS-X\d+|X-[A-Z0-9-]{1,40})$/
/** "It works" says nothing that a second reader can hold against a picture. A text needs one word that is not here. */
const EMPTY_WORDS = new Set('a an and the this that it its is was are all so to app erfana case test ok okay yes work works worked working fine good great nice perfect correct correctly right passed pass passes as expected same described well look looks looked here very everything now seem seems should no issue issues problem problems nothing wrong still just really properly done tests cases me'.split(' '))
const LEAST_WORDS = 3
const saysNothing = (text) => {
  const words = String(text ?? '').trim().split(/\s+/)
  return words.length < LEAST_WORDS || words.every((w) => EMPTY_WORDS.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) || !/[\p{L}\p{N}]/u.test(w))
}
const BATCH = 8

/** The name of a round is one folder: `.` and `..` would write next to the other rounds or above them. */
export function assertRoundName(id) {
  if (!/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error('use letters, digits, points and dashes in the name, and not points only')
}

const journalOf = (round) => join(round, 'journal.jsonl')
/** A computer that stopped can leave half a line. The round goes on, and the line keeps its place and stays in sight. */
const readLine = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return { kind: 'broken', text }
  }
}
export const readJournal = (round) =>
  existsSync(journalOf(round)) ? readFileSync(journalOf(round), 'utf8').split('\n').filter(Boolean).map(readLine) : []

const metaFile = (round) => join(round, 'round.json')
export const readMeta = (round) => JSON.parse(readFileSync(metaFile(round), 'utf8'))
/** On Windows another command or a scanner can hold a file for a moment. */
function patiently(work) {
  for (let i = 0; ; i++) {
    try {
      return work()
    } catch (e) {
      if (i === 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      sleepSync(20)
    }
  }
}

/** In one step: a computer that stops in the middle leaves the old file, not half of a new one. */
function writeWhole(file, text) {
  const part = `${file}.part`
  writeFileSync(part, text)
  patiently(() => renameSync(part, file))
}

export const writeMeta = (round, meta) => writeWhole(metaFile(round), `${JSON.stringify(meta, null, 2)}\n`)

/** When a round began. A file that cannot be read counts from its last change, so a later round is still the newest. */
function beganAt(round) {
  try {
    const meta = patiently(() => readMeta(round))
    if (typeof meta?.started === 'string') return { started: meta.started }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
  }
  return { started: statSync(metaFile(round)).mtime.toISOString(), damaged: true }
}

/** The newest round that `npm run manual -- round` made. */
export function currentRound(rounds) {
  const found = (existsSync(rounds) ? readdirSync(rounds) : [])
    .filter((n) => existsSync(metaFile(join(rounds, n))))
    .map((n) => ({ dir: join(rounds, n), ...beganAt(join(rounds, n)) }))
    .sort((a, b) => a.started.localeCompare(b.started))
  if (!found.length) throw new Error('there is no round. Start one: npm run manual -- round')
  const { dir, damaged } = found.at(-1)
  if (damaged) throw new Error(`the newest round is damaged: ${metaFile(dir)} cannot be read. Its results stay in journal.jsonl. Start a new one with another name: npm run manual -- round NAME`)
  return dir
}

export function add(round, entry) {
  const line = { t: new Date().toISOString(), ...entry }
  const before = existsSync(journalOf(round)) ? readFileSync(journalOf(round), 'utf8') : ''
  appendFileSync(journalOf(round), `${before && !before.endsWith('\n') ? '\n' : ''}${JSON.stringify(line)}\n`)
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
  if (saysNothing(entry.saw)) throw new Error(`say what stood on the screen, in ${LEAST_WORDS} words or more, and not only that it was right. Example: "the tree shows notes.md"`)
  // A secret on the screen: the rules want words only.
  const wordsOnly = entry.result === 'FAIL' && findings.get(entry.finding)?.safety && !entry.pictures?.length
  if (!wordsOnly) needPictures(entry.pictures, pictures)
  if (row?.who === 'Person' && !entry.person) throw new Error(`${entry.case} needs a person. With a person who did their part, add --person`)
  if (entry.result === 'KNOWN' && !row?.expected.includes('KNOWN:')) throw new Error(`${entry.case} names no known fault. Write FAIL with a finding`)
  if (entry.result === 'FAIL' && !['fault', 'doubt'].includes(findings.get(entry.finding)?.about)) throw new Error('first save the fault or doubt, then add --finding F01')
  if (entry.result !== 'PASS') return
  if (row && /Shell:/.test(row.steps) && !entry.disk?.trim()) throw new Error(`${entry.case} has a Shell: step. Say what the command printed: --disk "…"`)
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

/** Writes the table of results.md again from the journal, so that `cases --todo` and a person can read it. What a person wrote there stays. */
export function writeResults(round, results) {
  const file = join(round, 'results.md')
  const cell = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replaceAll('|', '\\|')
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : ['# Results']
  // A person can have another table above this one too.
  const line = lines.findIndex((l, i) => /^\|\s*:?-{3}/.test(l) && /^\|\s*Case\s*\|\s*Result\s*\|/i.test(lines[i - 1]))
  const top = line < 0 ? [...lines.join('\n').trimEnd().split('\n'), '', '| Case | Result | What I saw |', '|---|---|---|'] : lines.slice(0, line + 1)
  const rest = line < 0 ? [] : lines.slice(line + 1)
  // Only the rows right under the line belong to this table. A person can have another table below it.
  const end = rest.findIndex((l) => !l.startsWith('|'))
  const byHand = rest.slice(0, end < 0 ? rest.length : end).filter((l) => !results.has(l.split('|')[1].replace(/[*`\s]/g, '')))
  const below = end < 0 ? '' : rest.slice(end).join('\n').trim()
  const rows = [...results.values()].map((r) => `| ${r.case} | ${r.result} | ${cell([r.saw, r.disk && `Disk: ${r.disk}`, r.finding, ...(r.pictures ?? []).map((p) => `pictures/${p}`)].filter(Boolean).join(' – '))} |`)
  writeWhole(file, `${[...top, ...rows, ...byHand, ...(below ? ['', below] : [])].join('\n')}\n`)
}

// The pause holds for every round of this checkout, so a person can use it without knowing the name of the round.
const pauseFile = (rounds) => join(rounds, 'PAUSE')
export const isPaused = (rounds) => existsSync(pauseFile(rounds))
export const pause = (rounds) => writeFileSync(pauseFile(rounds), 'A person wants the mouse. Made by: npm run manual -- pause\n')
export const goOn = (rounds) => rmSync(pauseFile(rounds), { force: true })

const sleepSync = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** One mouse: a second chain waits for nobody, it is refused. */
export function takeMouse(rounds) {
  const file = join(rounds, 'MOUSE')
  const release = lock(file, 'another command has the mouse')
  // A chain can take minutes, so it shows that it still runs.
  const sign = globalThis.setInterval(() => keep(file), SIGN_MS)
  sign.unref()
  return () => {
    globalThis.clearInterval(sign)
    release()
  }
}

/** Two commands at the same time would both read, and the second would write over the first. So one waits for the other. */
export function oneAtATime(round, work) {
  const end = Date.now() + 10_000
  for (;;) {
    let release
    try {
      release = lock(join(round, 'WRITING'), 'another command writes in this round')
    } catch (e) {
      if (!e.busy || Date.now() > end) throw e
      sleepSync(30)
      continue
    }
    try {
      return work()
    } finally {
      release()
    }
  }
}

/** The process that has the lock; 0 when nobody has it; undefined while that is not clear, because the file is just made or deleted. */
function holder(file) {
  try {
    const text = readFileSync(file, 'utf8')
    if (!text && Date.now() - statSync(file).mtimeMs <= 2000) return undefined
    return Number.isInteger(Number(text)) && Number(text) > 0 ? Number(text) : 0
  } catch {
    return undefined
  }
}

/** True when this process made the file. Windows says EPERM while another process deletes it. */
function make(file) {
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' })
    return true
  } catch (e) {
    if (['EEXIST', 'EPERM', 'EBUSY'].includes(e.code)) return false
    throw e
  }
}

/** A command that still runs wrote or touched its lock within this time. The number of a process says too little: the system gives it to another program later. */
const QUIET_MS = 60_000
const SIGN_MS = 10_000

/** True when the command that made this lock is gone. */
function isLeft(file) {
  const pid = holder(file)
  if (pid === undefined) return false
  const left = pid === 0 || !isAlive(pid) || Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > QUIET_MS
  // The command can end, and another take the lock, between the two looks above.
  return left && holder(file) === pid
}

/** Shows that the command with this lock still runs. */
function keep(file) {
  if (holder(file) !== process.pid) return
  try {
    utimesSync(file, new Date(), new Date())
  } catch {
    // A scanner can hold the file for a moment. The next sign comes soon.
  }
}

/**
 * Takes away the lock of a process that is gone. Only the process with the broom may do this, and it looks again first,
 * or it could take away the new lock of another. The broom is a lock too: one that a crash left is cleared in the same way.
 */
function clear(file) {
  const broom = `${file}.clear`
  if (!make(broom)) {
    if (isLeft(broom)) clear(broom)
    return
  }
  try {
    if (isLeft(file)) patiently(() => rmSync(file, { force: true }))
  } finally {
    open(broom)
  }
}

/** Gives the function that opens the lock again. A lock of a process that is gone does not count. */
function lock(file, busy) {
  const end = Date.now() + QUIET_MS + 5000
  for (let i = 0; !make(file); i++) {
    if (isLeft(file)) {
      if (Date.now() > end) throw new Error(`The lock of a command that is gone cannot be taken away. When no such command runs, delete ${file} and ${file}.clear`)
      clear(file)
    }
    // Nobody is named while the file is just made or deleted. That lasts a moment only.
    else if (i === 20 || holder(file) !== undefined) throw Object.assign(new Error(`${busy} (process ${holder(file) || 'unknown'}). When no such command runs, delete ${file}`), { busy: true })
    if (i) sleepSync(20)
  }
  return () => open(file)
}

/** A scanner can hold the file for a moment. The entry is saved by then, so this never fails: the lock of a process that is gone does not count. */
function open(file) {
  for (let i = 0; i < 20 && existsSync(file); i++) {
    const pid = holder(file)
    if (pid !== undefined && pid !== process.pid) return
    try {
      if (pid) return rmSync(file, { force: true })
    } catch {
      // Once more, after the pause.
    }
    sleepSync(20)
  }
}
