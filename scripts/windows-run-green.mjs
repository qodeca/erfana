// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Did the `Windows checks` job of e2e-nightly.yml pass for this commit? release.yml asks before it builds.
//
//   node scripts/windows-run-green.mjs <commit>
//
// Exit 0: yes. 1: no such green job. 2: GitHub did not answer.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const WORKFLOW = 'e2e-nightly.yml'
export const JOB = 'Windows checks'

/**
 * The first run that holds a green Windows job, or null. `jobsOf(runId)` gives a run's jobs. Only a night run or one
 * started by hand counts: those take the workflow file from this very commit, a pull request run does not.
 */
export function greenWindowsRun(runs, commit, jobsOf) {
  const own = runs.filter((run) => run.head_sha === commit && ['schedule', 'workflow_dispatch'].includes(run.event))
  return own.find((run) => jobsOf(run.id).some((job) => job.name === JOB && job.conclusion === 'success')) ?? null
}

/** One GitHub API read; stops the script when GitHub does not answer. */
function api(route) {
  const run = spawnSync('gh', ['api', route], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.status !== 0) {
    console.error(`::error::GitHub did not answer ${route}: ${run.stderr || run.error?.message}`)
    process.exit(2)
  }
  return JSON.parse(run.stdout)
}

function main() {
  const commit = process.argv[2] ?? ''
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    console.error('usage: node scripts/windows-run-green.mjs <full commit id>')
    process.exit(2)
  }
  const actions = `/repos/${process.env.GITHUB_REPOSITORY || 'qodeca/erfana'}/actions`
  const { workflow_runs: runs } = api(`${actions}/workflows/${WORKFLOW}/runs?head_sha=${commit}&per_page=100`)
  const green = greenWindowsRun(runs, commit, (id) => api(`${actions}/runs/${id}/jobs?per_page=100`).jobs)
  if (green === null) {
    console.error(`::error::No green "${JOB}" job for ${commit}. Start one: gh workflow run ${WORKFLOW} --ref <branch at this commit> -f part=windows`)
    process.exit(1)
  }
  console.log(`"${JOB}" is green for ${commit}: ${green.html_url}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
