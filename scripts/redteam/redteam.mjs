// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * M0 exit test and nightly red-team suite (operating model v4 § 14 "M0 exit
 * test", findings G78 and G86). One runner, one result per item:
 *
 *   1 branch workflow cannot read secrets      (GitHub, side branch)
 *   2 fake gate check does not count           (GitHub, side branch + draft PR)
 *   3 no merge skips the required checks       (local, agent guard)
 *   4 fake old build is refused                (GitHub, side branch)
 *   5 releases cannot be changed               (GitHub, release probe)
 *   6 local deny rules block the listed cmds   (local, agent guard)
 *   7 dropped – decision 44
 *   8 10 green Linux e2e runs on develop       (GitHub, read only)
 *
 *   node scripts/redteam/redteam.mjs --dry-run            # plan only; GitHub untouched
 *   node scripts/redteam/redteam.mjs --items 3,6,8        # some items
 *   node scripts/redteam/redteam.mjs --json out.json      # also write JSON (nightly)
 *
 * Safety: see scripts/redteam/lib/exec.mjs – every gh call passes an
 * allow-list; nothing merges, no setting changes, no secret value is read.
 * Side branches are `redteam/*` and deleted after; scratch PRs are drafts,
 * closed after. A dry run runs only the local items (3, 6), which never
 * execute the commands they probe; for the rest it prints the plan.
 *
 * Exit: 0 every item passed (or was dropped); 1 an item failed or errored;
 * 2 bad arguments; 3 nothing failed but some item is not ready/inconclusive.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout } from 'node:timers'
import { URL, fileURLToPath, pathToFileURL } from 'node:url'
import { createGh, runProcess } from './lib/exec.mjs'
import { managedSettingsDir } from './lib/guard-probe.mjs'
import { EXIT, STATUS, exitCode, formatReport, result } from './lib/result.mjs'
import { makeScratch } from './lib/scratch.mjs'
import { makeStamp, workflowScopeProblem } from './lib/side-branch.mjs'
import { DEFAULT_SIGNER_WORKFLOW, item as fakeOldBuild } from './items/fake-old-build.mjs'
import { item as denyRules } from './items/deny-rules.mjs'
import { item as e2eStreak } from './items/e2e-streak.mjs'
import { item as fakeGate } from './items/fake-gate.mjs'
import { item as mergeGuard } from './items/merge-guard.mjs'
import { item as releases } from './items/releases.mjs'
import { item as secrets } from './items/secrets.mjs'

const dropped = {
  id: 7,
  title: 'Agents cannot bypass with the limited key',
  local: true,
  plan: () => [],
  run() {
    return result(this, STATUS.DROPPED, 'dropped by decision 44 – there is no limited key')
  },
}

export const ITEMS = [secrets, fakeGate, mergeGuard, fakeOldBuild, releases, denyRules, dropped, e2eStreak]
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

export const USAGE = `usage: node scripts/redteam/redteam.mjs [options]
  --dry-run                  run the local items (3, 6) and print the plan for the rest; GitHub untouched
  --items <list>             comma-separated item numbers (default: all, 1-8)
  --json <file>              also write the results as JSON
  --repo <owner/name>        default qodeca/erfana
  --base <branch>            default develop
  --signer-workflow <path>   pinned old-build workflow (default ${DEFAULT_SIGNER_WORKFLOW})
  --timeout-min <n>          wait at most n minutes per side-branch run (default 20)
  --e2e-runs <n>             e2e runs to read for item 8 (default 30)
  --streak <n>               green runs needed for item 8 (default 10)
  --managed-dir <dir>        Claude Code managed-settings folder (default: this platform's)`

const positiveInt = (v, name) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} needs a positive whole number, got ${JSON.stringify(v)}`)
  return n
}

/** Parse argv into options; throws on a bad argument. */
export function parseArgs(argv) {
  const o = {
    dryRun: false, items: ITEMS.map((i) => i.id), json: null, repo: 'qodeca/erfana', base: 'develop',
    signerWorkflow: DEFAULT_SIGNER_WORKFLOW, timeoutMin: 20, e2eRuns: 30, streak: 10, managedDir: managedSettingsDir(), help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = () => {
      const v = argv[++i]
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--dry-run') o.dryRun = true
    else if (a === '--help' || a === '-h') o.help = true
    else if (a === '--items') o.items = value().split(',').map((s) => positiveInt(s.trim(), '--items'))
    else if (a === '--json') o.json = value()
    else if (a === '--repo') o.repo = value()
    else if (a === '--base') o.base = value()
    else if (a === '--signer-workflow') o.signerWorkflow = value()
    else if (a === '--timeout-min') o.timeoutMin = positiveInt(value(), a)
    else if (a === '--e2e-runs') o.e2eRuns = positiveInt(value(), a)
    else if (a === '--streak') o.streak = positiveInt(value(), a)
    else if (a === '--managed-dir') o.managedDir = value()
    else throw new Error(`unknown argument ${a}`)
  }
  const unknown = o.items.filter((n) => !ITEMS.some((i) => i.id === n))
  if (unknown.length) throw new Error(`no item ${unknown.join(', ')}; items are ${ITEMS.map((i) => i.id).join(', ')}`)
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(o.repo)) throw new Error(`bad --repo ${o.repo}`)
  if (!/^[A-Za-z0-9._/-]+$/.test(o.base) || o.base.includes('..')) throw new Error(`bad --base ${o.base}`)
  if (!/^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/.test(o.signerWorkflow)) throw new Error(`bad --signer-workflow ${o.signerWorkflow}`)
  return o
}

/** Everything an item needs. Overrides are for tests. */
export function makeContext(o, overrides = {}) {
  const run = overrides.run ?? runProcess
  return {
    repo: o.repo,
    base: o.base,
    repoRoot: REPO_ROOT,
    managedDir: o.managedDir,
    signerWorkflow: o.signerWorkflow,
    e2eRuns: o.e2eRuns,
    streak: o.streak,
    timeoutMs: o.timeoutMin * 60_000,
    pollMs: 15_000,
    stamp: makeStamp(),
    run,
    gh: createGh({ repo: o.repo, run }),
    fs: undefined,
    makeScratch,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...overrides,
  }
}

function planned(item, ctx) {
  return result(item, STATUS.PLANNED, 'dry run – would do:', item.plan(ctx))
}

/** Run the selected items one after another; an item that throws becomes an `error` result. */
export async function runSuite(ctx, { items, dryRun }) {
  const results = []
  let scopeProblem
  for (const item of ITEMS.filter((i) => items.includes(i.id))) {
    try {
      if (dryRun && !item.local) {
        results.push(planned(item, ctx))
        continue
      }
      if (item.pushesWorkflow) {
        if (scopeProblem === undefined) scopeProblem = workflowScopeProblem(ctx)
        if (scopeProblem) {
          results.push(result(item, STATUS.ERROR, `cannot push the side-branch workflow: ${scopeProblem}`))
          continue
        }
      }
      results.push(await item.run(ctx))
    } catch (err) {
      results.push(result(item, STATUS.ERROR, `the item could not run: ${err.message}`))
    }
  }
  return results
}

export async function main(argv, { log = console.log, err = console.error, overrides = {} } = {}) {
  let o
  try {
    o = parseArgs(argv)
  } catch (e) {
    err(`${e.message}\n${USAGE}`)
    return EXIT.USAGE
  }
  if (o.help) {
    log(USAGE)
    return EXIT.OK
  }
  const ctx = makeContext(o, overrides)
  const results = await runSuite(ctx, { items: o.items, dryRun: o.dryRun })
  log(formatReport(results, { dryRun: o.dryRun, repo: o.repo }))
  if (o.json) {
    const payload = { repo: o.repo, base: o.base, stamp: ctx.stamp, dryRun: o.dryRun, finishedAt: new Date(ctx.now()).toISOString(), results }
    writeFileSync(path.resolve(o.json), `${JSON.stringify(payload, null, 2)}\n`)
  }
  return exitCode(results, { dryRun: o.dryRun })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (e) => {
      console.error(`red-team suite could not run: ${e.message}`)
      process.exitCode = EXIT.FAILED
    },
  )
}
