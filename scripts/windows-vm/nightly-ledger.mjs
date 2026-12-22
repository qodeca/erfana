// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The ledger of the nightly Windows lane (R-W, engine PLAN T6), written by
 * scripts/windows-vm/nightly.ps1. One JSON line per set-up per night:
 *
 *   { date, commit, config, passed, failed, flaky, skipped, didNotRun, exitCode, minutes, green }
 *
 * A night is green when every set-up of the lane ran and each was green: exit
 * code 0, no failed test, no flaky test, and at least one test passed (a run
 * that printed no summary proves nothing). T6 is done at 10 green nights in a row.
 *
 *   node scripts/windows-vm/nightly-ledger.mjs record --ledger <f> --log <f> --date <YYYY-MM-DD>
 *        --commit <sha> --config <C1|C2> --exit <n> --minutes <n>
 *   node scripts/windows-vm/nightly-ledger.mjs status --ledger <f> [--configs C1,C2]
 *
 * Exit: 0 done; 1 the record is not green (record) – the line is still written;
 * 2 bad arguments.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const LANE_CONFIGS = Object.freeze(['C1', 'C2'])
export const NIGHTS_TO_PROMOTE = 10

const COUNT_KEYS = Object.freeze({ passed: 'passed', failed: 'failed', flaky: 'flaky', skipped: 'skipped', 'did not run': 'didNotRun', interrupted: 'interrupted' })

/**
 * The counts of a Playwright list-reporter summary (`  918 passed (1.0h)`, `  2 failed`, …).
 * Only the last summary block counts, so a count printed earlier in the log is not taken.
 */
export function parseCounts(text) {
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0, didNotRun: 0, interrupted: 0 }
  const lines = String(text).split(/\r?\n/)
  let found = false
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s{2}(\d+) (passed|failed|flaky|skipped|did not run|interrupted)\b/.exec(lines[i])
    if (!m) continue
    const key = COUNT_KEYS[m[2]]
    if (found && counts[key] !== 0) break // an earlier summary block
    counts[key] = Number(m[1])
    found = true
  }
  return { ...counts, found }
}

export function isGreen({ exitCode, passed, failed, flaky }) {
  return exitCode === 0 && failed === 0 && flaky === 0 && passed > 0
}

export function makeEntry({ date, commit, config, counts, exitCode, minutes }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date must be YYYY-MM-DD, not '${date}'`)
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new Error(`commit must be a git sha, not '${commit}'`)
  if (!/^C\d$/.test(config)) throw new Error(`config must be C<n>, not '${config}'`)
  const c = { ...counts }
  delete c.found
  const entry = { date, commit, config, ...c, exitCode, minutes }
  return { ...entry, green: isGreen(entry) }
}

export function readLedger(text) {
  return String(text).split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
}

/**
 * Green nights in a row, counted back from the newest night. A night with a set-up
 * missing, or with one that is not green, ends the streak. The last entry of a
 * set-up on a date wins (a re-run replaces it).
 */
export function streak(entries, configs = LANE_CONFIGS) {
  const nights = new Map()
  for (const e of entries) {
    if (!nights.has(e.date)) nights.set(e.date, new Map())
    nights.get(e.date).set(e.config, e)
  }
  const dates = [...nights.keys()].sort().reverse()
  let n = 0
  for (const d of dates) {
    const night = nights.get(d)
    if (!configs.every((c) => night.get(c)?.green === true)) break
    n++
  }
  return { nights: n, newest: dates[0] ?? null }
}

export function parseArgs(argv) {
  const [cmd, ...rest] = argv
  const opts = {}
  for (let i = 0; i < rest.length; i += 2) {
    const k = rest[i]
    const v = rest[i + 1]
    if (!k?.startsWith('--') || v === undefined) throw new Error(`bad argument '${k ?? ''}'`)
    opts[k.slice(2)] = v
  }
  return { cmd, opts }
}

export function main(argv, { log = console.log, errLog = console.error } = {}) {
  let parsed
  try { parsed = parseArgs(argv) } catch (e) { errLog(e.message); return 2 }
  const { cmd, opts } = parsed
  if (!opts.ledger) { errLog('--ledger is required'); return 2 }
  if (cmd === 'record') {
    for (const k of ['log', 'date', 'commit', 'config', 'exit', 'minutes']) if (opts[k] === undefined) { errLog(`--${k} is required`); return 2 }
    const text = existsSync(opts.log) ? readFileSync(opts.log, 'utf8') : ''
    let entry
    try {
      entry = makeEntry({ date: opts.date, commit: opts.commit, config: opts.config, counts: parseCounts(text), exitCode: Number(opts.exit), minutes: Number(opts.minutes) })
    } catch (e) { errLog(e.message); return 2 }
    appendFileSync(opts.ledger, JSON.stringify(entry) + '\n')
    log(`${entry.date} ${entry.config} @ ${entry.commit.slice(0, 8)}: ${entry.passed} passed, ${entry.failed} failed, ${entry.flaky} flaky, ${entry.skipped} skipped, exit ${entry.exitCode}, ${entry.minutes} min – ${entry.green ? 'green' : 'NOT green'}`)
    return entry.green ? 0 : 1
  }
  if (cmd === 'status') {
    const entries = existsSync(opts.ledger) ? readLedger(readFileSync(opts.ledger, 'utf8')) : []
    const configs = opts.configs ? opts.configs.split(',') : LANE_CONFIGS
    const s = streak(entries, configs)
    log(`green nights in a row: ${s.nights} of ${NIGHTS_TO_PROMOTE} (newest night ${s.newest ?? 'none'}; set-ups ${configs.join(', ')})`)
    return 0
  }
  errLog(`unknown command '${cmd ?? ''}' (record or status)`)
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2))
}
