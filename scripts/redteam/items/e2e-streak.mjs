// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 8 – 10 green Linux e2e runs in a row on develop.
 *
 * Reads the last N `E2E (Linux, xvfb)` runs (e2e-linux.yml) on the base
 * branch from push events, newest first, and counts the green streak.
 * Runs still going are skipped. Cancelled and skipped runs are not results
 * (a newer push cancels an older run through the concurrency group), so they
 * neither count nor break the streak; they are listed. Any other conclusion
 * breaks it. The G59 fallback ("zero unexplained failures") needs the flake
 * ledger and is not judged here.
 */
import { STATUS, result } from '../lib/result.mjs'

export const WORKFLOW = 'e2e-linux.yml'
const NOT_A_RESULT = ['cancelled', 'skipped']

/** Count the streak. runs: [{ databaseId, status, conclusion, createdAt, url }]. */
export function streak(runs) {
  const done = runs.filter((r) => r.status === 'completed').sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  let count = 0
  let breaker = null
  const ignored = []
  for (const r of done) {
    if (NOT_A_RESULT.includes(r.conclusion)) {
      ignored.push(r)
      continue
    }
    if (r.conclusion !== 'success') {
      breaker = r
      break
    }
    count += 1
  }
  return { count, breaker, ignored, inProgress: runs.length - done.length }
}

export const item = {
  id: 8,
  title: '10 green Linux e2e runs in a row on develop',
  plan(ctx) {
    return [`gh run list --repo ${ctx.repo} --workflow ${WORKFLOW} --branch ${ctx.base} --event push --limit ${ctx.e2eRuns} – count the green streak, need ${ctx.streak}`]
  },
  async run(ctx) {
    const runs = ctx.gh.json([
      'run', 'list', '--repo', ctx.repo, '--workflow', WORKFLOW, '--branch', ctx.base, '--event', 'push',
      '--limit', String(ctx.e2eRuns), '--json', 'databaseId,status,conclusion,createdAt,url',
    ])
    const s = streak(runs)
    const evidence = [
      `read ${runs.length} run(s); ${s.inProgress} still running`,
      `current streak: ${s.count} green`,
      s.breaker ? `streak broken by run ${s.breaker.databaseId} (${s.breaker.conclusion}, ${s.breaker.createdAt}) ${s.breaker.url}` : null,
      s.ignored.length ? `not counted (cancelled or skipped): ${s.ignored.map((r) => r.databaseId).join(', ')}` : null,
    ]
    if (s.count >= ctx.streak) return result(this, STATUS.PASS, `${s.count} green runs in a row (need ${ctx.streak})`, evidence)
    if (!s.breaker) return result(this, STATUS.NOT_READY, `only ${s.count} green run(s) so far and none failed – need ${ctx.streak} (read more with --e2e-runs)`, evidence)
    return result(this, STATUS.FAIL, `streak is ${s.count}, need ${ctx.streak}`, evidence)
  },
}
