// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Nightly red-team run in GitHub Actions (finding G86, M1 build-map item 18),
 * run by .github/workflows/redteam-nightly.yml.
 *
 * CI_PLAN says, for every item of the suite, whether it runs on a GitHub
 * runner tonight, waits for an owner step, belongs on the agents' computer,
 * or was dropped. Only the `ci` items run; every other item is written into
 * the run summary as "not run" with its reason, so nothing drops out
 * silently. `checkPlan` refuses a plan that misses an item, or that puts a
 * side-branch or local item on a runner: the job holds only a read-only
 * GITHUB_TOKEN, which cannot push a workflow file, and a runner has no
 * installed agent guard, so either would report a result that proves nothing.
 *
 *   node scripts/redteam/nightly.mjs [--dry-run] [--repo o/r] [--json f] [--summary f]
 *
 * --summary defaults to $GITHUB_STEP_SUMMARY. Exit: 0 nothing failed (items
 * that are not ready yet are a warning, not a failure); 1 an item failed or
 * the suite could not run it – an accepted attack may have got through;
 * 2 bad arguments or a broken plan.
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXIT, STATUS, formatReport } from './lib/result.mjs'
import { ITEMS, makeContext, parseArgs, runSuite } from './redteam.mjs'

export const WHERE = Object.freeze({ CI: 'ci', WAITS: 'waits', LAPTOP: 'laptop', DROPPED: 'dropped' })

/**
 * Where each item runs, and why the others do not run here. Permissions
 * named below are GitHub's; the runbook steps are operating model § 18.
 */
export const CI_PLAN = Object.freeze([
  {
    id: 1,
    where: WHERE.WAITS,
    reason:
      'waits for an owner decision on which CI identity may read secret names (Secrets: read) and push a workflow file (Contents and Workflows: write) – the planned erfana-gate App has neither (runbook M0 step 7) – and for runbook M0 steps 5 and 8',
  },
  {
    id: 2,
    where: WHERE.WAITS,
    reason:
      'waits for runbook M0 steps 7 and 10 (erfana-gate App, owner-approval required from it) and an owner decision on which CI identity may push a workflow file and open a draft PR – the planned App has no write right for either',
  },
  { id: 3, where: WHERE.LAPTOP, reason: 'runs on the agents\' computer only: it asks the agent guard installed there (runbook M0 step 14); a runner has none' },
  {
    id: 4,
    where: WHERE.WAITS,
    reason: 'waits for the pinned old-build workflow (agent work) and an owner decision on which CI identity may push a workflow file (Workflows: write)',
  },
  {
    id: 5,
    where: WHERE.WAITS,
    reason:
      'waits for runbook M0 step 6 (immutable releases) and step 7 (erfana-gate App with Administration: read, to read that setting); the release probe also needs Contents: write for the job',
  },
  { id: 6, where: WHERE.LAPTOP, reason: 'runs on the agents\' computer only: it asks the agent guard and managed deny rules installed there (runbook M0 step 14); a runner has none' },
  { id: 7, where: WHERE.DROPPED, reason: 'dropped by decision 44 – there is no limited key' },
  { id: 8, where: WHERE.CI, reason: 'reads Linux e2e runs with the read-only GITHUB_TOKEN (Actions: read)' },
])

/** Throw unless `plan` names every suite item once and runs on a runner only items that can prove something there. */
export function checkPlan(plan = CI_PLAN, items = ITEMS) {
  const ids = plan.map((p) => p.id)
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i)
  if (dupes.length) throw new Error(`the nightly plan names item ${dupes.join(', ')} twice`)
  const missing = items.filter((i) => !ids.includes(i.id)).map((i) => i.id)
  if (missing.length) throw new Error(`the nightly plan leaves out item ${missing.join(', ')}; every item must run or say why not`)
  for (const p of plan) {
    const item = items.find((i) => i.id === p.id)
    if (!item) throw new Error(`the nightly plan names item ${p.id}, which the suite does not have`)
    if (!Object.values(WHERE).includes(p.where)) throw new Error(`item ${p.id}: unknown place ${JSON.stringify(p.where)}`)
    if (!p.reason?.trim()) throw new Error(`item ${p.id}: no reason given`)
    if (p.where === WHERE.CI && (item.local || item.pushesWorkflow)) {
      throw new Error(`item ${p.id} cannot run on a runner with a read-only token: it ${item.local ? 'probes the locally installed guard' : 'pushes a workflow file'}`)
    }
  }
  return plan
}

/** Item ids that run on the runner, in suite order. */
export const ciItems = (plan = CI_PLAN) => plan.filter((p) => p.where === WHERE.CI).map((p) => p.id)

/** The items that do not run here, as result-like rows: [{ id, title, status: 'not run', reason }]. */
export function notRun(plan = CI_PLAN, items = ITEMS) {
  const label = { [WHERE.WAITS]: 'not run – waits', [WHERE.LAPTOP]: 'not run – laptop only', [WHERE.DROPPED]: 'dropped' }
  return plan
    .filter((p) => p.where !== WHERE.CI)
    .map((p) => ({ id: p.id, title: items.find((i) => i.id === p.id).title, status: label[p.where], reason: p.reason }))
}

/** Nightly exit: 1 when an item failed or broke, else 0 – not-ready and inconclusive items are warnings. */
export function nightlyExit(results) {
  return results.some((r) => r.status === STATUS.FAIL || r.status === STATUS.ERROR) ? EXIT.FAILED : EXIT.OK
}

const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

/** Markdown for $GITHUB_STEP_SUMMARY: verdict, one row per item, then the full report. */
export function formatSummary(results, skipped, { repo, base, dryRun = false, report = '' }) {
  const failed = results.filter((r) => r.status === STATUS.FAIL || r.status === STATUS.ERROR)
  const unproven = results.filter((r) => r.status === STATUS.NOT_READY || r.status === STATUS.INCONCLUSIVE)
  const verdict = dryRun
    ? 'DRY RUN – nothing on GitHub was read or changed'
    : failed.length
      ? `FAILED – item ${failed.map((r) => r.id).join(', ')} failed or could not run; an accepted attack may have got through`
      : unproven.length
        ? `nothing failed; item ${unproven.map((r) => r.id).join(', ')} not proven yet`
        : 'every item that ran passed'
  const rows = [
    ...results.map((r) => ({ id: r.id, line: `| ${r.id} | ${cell(r.title)} | ${r.status} | ${cell(r.summary)} |` })),
    ...skipped.map((s) => ({ id: s.id, line: `| ${s.id} | ${cell(s.title)} | ${s.status} | ${cell(s.reason)} |` })),
  ].sort((a, b) => a.id - b.id)
  return [
    `## Red-team suite, nightly – ${repo} (${base})`,
    '',
    `**${verdict}**`,
    '',
    '| Item | Attack | Result | Detail |',
    '|---|---|---|---|',
    ...rows.map((r) => r.line),
    '',
    'What each item needs before it can run here: docs/testing/redteam-suite.md § Running it nightly.',
    '',
    '<details><summary>Full report</summary>',
    '',
    '````text',
    report,
    '````',
    '',
    '</details>',
    '',
  ].join('\n')
}

export const USAGE = `usage: node scripts/redteam/nightly.mjs [options]
  --dry-run            print the plan for the items that run here; GitHub untouched
  --repo <owner/name>  default qodeca/erfana
  --json <file>        also write the results, and the items not run, as JSON
  --summary <file>     append a Markdown summary (default: $GITHUB_STEP_SUMMARY, if set)`

/** Parse the nightly options; throws on a bad argument. */
export function parseNightlyArgs(argv, env = process.env) {
  const o = { dryRun: false, repo: 'qodeca/erfana', json: null, summary: env.GITHUB_STEP_SUMMARY || null, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--dry-run') o.dryRun = true
    else if (a === '--help' || a === '-h') o.help = true
    else if (a === '--repo') o.repo = value()
    else if (a === '--json') o.json = value()
    else if (a === '--summary') o.summary = value()
    else throw new Error(`unknown argument ${a}`)
  }
  return o
}

/** GitHub Actions annotations, so a red night names its item on the run page. */
function annotations(results) {
  return results
    .filter((r) => r.status !== STATUS.PASS && r.status !== STATUS.PLANNED)
    .map((r) => `::${r.status === STATUS.FAIL || r.status === STATUS.ERROR ? 'error' : 'warning'} title=Red-team item ${r.id}::${r.summary}`)
}

export async function main(argv, { log = console.log, err = console.error, env = process.env, overrides = {} } = {}) {
  let n
  let o
  try {
    n = parseNightlyArgs(argv, env)
    if (n.help) {
      log(USAGE)
      return EXIT.OK
    }
    checkPlan()
    o = parseArgs(['--items', ciItems().join(','), '--repo', n.repo])
  } catch (e) {
    err(`${e.message}\n${USAGE}`)
    return EXIT.USAGE
  }
  const ctx = makeContext(o, overrides)
  const results = await runSuite(ctx, { items: o.items, dryRun: n.dryRun })
  const skipped = notRun()
  const report = formatReport(results, { dryRun: n.dryRun, repo: o.repo })
  log(report)
  for (const s of skipped) log(`[${s.status.toUpperCase()}] ${s.id}. ${s.title}\n    ${s.reason}`)
  if (env.GITHUB_ACTIONS === 'true') for (const line of annotations(results)) log(line)
  if (n.summary) appendFileSync(path.resolve(n.summary), formatSummary(results, skipped, { repo: o.repo, base: o.base, dryRun: n.dryRun, report }))
  if (n.json) {
    const payload = { repo: o.repo, base: o.base, stamp: ctx.stamp, dryRun: n.dryRun, finishedAt: new Date(ctx.now()).toISOString(), results, notRun: skipped }
    writeFileSync(path.resolve(n.json), `${JSON.stringify(payload, null, 2)}\n`)
  }
  return n.dryRun ? EXIT.OK : nightlyExit(results)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (e) => {
      console.error(`nightly red-team run could not run: ${e.message}`)
      process.exitCode = EXIT.FAILED
    },
  )
}
