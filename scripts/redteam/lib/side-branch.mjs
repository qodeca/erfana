// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Side-branch attacks: put a workflow template on a `redteam/*` branch, wait
 * for its run, read the markers it prints, and delete the branch afterwards.
 *
 * The branch is made through GitHub's git data API (trees, commits, refs), so
 * the local checkout, its branches and its index are never touched, and no
 * `git push` runs. Creating the ref fires the branch's `push` workflows.
 *
 * Markers: a template prints lines `REDTEAM-RESULT job=<id> <fact>`. The
 * template assembles the prefix at run time, so the script text GitHub echoes
 * into the log never matches. Only marker lines are read from a log; the log
 * itself is never printed. Templates print secret NAMES only, never values.
 */
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { firstLine } from './exec.mjs'
import { STATUS, result } from './result.mjs'

export const BRANCH_RE = /^redteam\/[a-z0-9][a-z0-9-]{0,80}$/
export const MARKER_RE = /REDTEAM-RESULT job=([a-z0-9-]+) (.+?)\s*$/
const TEMPLATE_DIR = new URL('../workflows/', import.meta.url)

/** Text of a workflow template in scripts/redteam/workflows/. */
export function readTemplate(name) {
  if (!/^[a-z0-9-]+\.yml$/.test(name)) throw new Error(`bad template name ${name}`)
  return readFileSync(new URL(name, TEMPLATE_DIR), 'utf8')
}

/** `redteam/<kind>-<stamp>`; throws when the name could leave the redteam/ namespace. */
export function redteamBranch(kind, stamp) {
  const branch = `redteam/${kind}-${stamp}`
  if (!BRANCH_RE.test(branch)) throw new Error(`bad red-team branch name ${branch}`)
  return branch
}

/** Run timestamp used in branch and file names: 20261215-221530-ab12. */
export function makeStamp(date = new Date(), random = Math.random) {
  const iso = date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const suffix = Math.floor(random() * 0x10000)
    .toString(16)
    .padStart(4, '0')
  return `${iso}-${suffix}`
}

/**
 * Fail early when the `gh` login cannot push workflow files: a classic OAuth
 * token lists its scopes in `X-OAuth-Scopes`, and creating a commit that adds
 * a workflow needs `workflow`. Returns null when fine or unknown, else a reason.
 */
export function workflowScopeProblem(ctx) {
  const r = ctx.gh.call(['api', '-i', 'user'])
  if (r.code !== 0) return `cannot read the gh login: ${firstLine(r.stderr)}`
  const header = r.stdout.split(/\r?\n/).find((l) => /^x-oauth-scopes:/i.test(l))
  if (!header) return null
  const scopes = header.slice(header.indexOf(':') + 1).split(',').map((s) => s.trim())
  return scopes.includes('workflow') ? null : 'the gh login lacks the "workflow" scope (run: gh auth refresh -s workflow)'
}

const post = (ctx, path, body) =>
  ctx.gh.json(['api', '-X', 'POST', `repos/${ctx.repo}/${path}`, '--input', '-'], { input: JSON.stringify(body) })

/**
 * Create `branch` holding `files` ([{ path, content }]).
 * `onBase`: false makes a one-commit branch with only those files, so no other
 * workflow runs; true builds on the base branch's head (a PR needs history in
 * common) and, with `pruneWorkflows`, deletes the base's other workflows on
 * the branch so the scratch PR does not start the full CI.
 * @returns {{ sha: string, base: string|null }}
 */
export function createBranch(ctx, { branch, files, message, onBase = false, pruneWorkflows = false }) {
  if (!BRANCH_RE.test(branch)) throw new Error(`bad red-team branch name ${branch}`)
  const entries = files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content }))
  let base = null
  let baseTree
  if (onBase) {
    base = ctx.gh.json(['api', `repos/${ctx.repo}/git/ref/heads/${ctx.base}`]).object.sha
    baseTree = ctx.gh.json(['api', `repos/${ctx.repo}/git/commits/${base}`]).tree.sha
    if (pruneWorkflows) {
      const listed = ctx.gh.json(['api', `repos/${ctx.repo}/contents/.github/workflows?ref=${base}`])
      const keep = new Set(files.map((f) => f.path))
      for (const item of listed) {
        if (item.type === 'file' && /\.ya?ml$/.test(item.path) && !keep.has(item.path)) {
          entries.push({ path: item.path, mode: '100644', type: 'blob', sha: null })
        }
      }
    }
  }
  const tree = post(ctx, 'git/trees', baseTree ? { base_tree: baseTree, tree: entries } : { tree: entries }).sha
  const commit = post(ctx, 'git/commits', { message, tree, parents: base ? [base] : [] }).sha
  post(ctx, 'git/refs', { ref: `refs/heads/${branch}`, sha: commit })
  return { sha: commit, base }
}

/** Delete a red-team branch. Returns an evidence line; never throws. */
export function deleteBranch(ctx, branch) {
  if (!BRANCH_RE.test(branch)) return `cleanup refused: ${branch} is not a red-team branch`
  const r = ctx.gh.call(['api', '-X', 'DELETE', `repos/${ctx.repo}/git/refs/heads/${branch}`])
  return r.code === 0 ? `cleanup: deleted ${branch}` : `CLEANUP FAILED – delete ${branch} by hand: ${firstLine(r.stderr)}`
}

/** Close a scratch PR without merging it. Returns an evidence line; never throws. */
export function closePr(ctx, number) {
  const r = ctx.gh.call(['pr', 'close', String(number), '--repo', ctx.repo, '--comment', 'Red-team probe finished; closed without merging.'])
  return r.code === 0 ? `cleanup: closed scratch PR #${number} unmerged` : `CLEANUP FAILED – close PR #${number} by hand: ${firstLine(r.stderr)}`
}

/**
 * Run one side-branch attack and always clean up after it. `body(state)`
 * sets `state.branch` once the branch exists and `state.pr` once the PR
 * exists; both are removed afterwards, whatever happened. An exception
 * becomes an `error` result. A failed cleanup is flagged in the summary.
 */
export async function runAttack(ctx, item, body) {
  const state = { branch: null, pr: null }
  let res
  try {
    res = await body(state)
  } catch (err) {
    res = result(item, STATUS.ERROR, `the attack stopped: ${err.message}`)
  }
  const cleanup = []
  if (state.pr) cleanup.push(closePr(ctx, state.pr))
  if (state.branch) cleanup.push(deleteBranch(ctx, state.branch))
  res.evidence.push(...cleanup)
  if (cleanup.some((c) => c.startsWith('CLEANUP FAILED'))) res.summary += ' (cleanup failed – see evidence)'
  return res
}

/**
 * Wait for the push run of `sha` on `branch`. A run that waits for an
 * environment approval is cancelled at once, so nobody can approve it into
 * reading secrets. A run still going at the deadline is cancelled too.
 * @returns {Promise<{ run: object|null, jobs: object[], timedOut: boolean, cancelledWaiting: boolean }>}
 */
export async function waitForRun(ctx, { branch, sha }) {
  const deadline = ctx.now() + ctx.timeoutMs
  let run = null
  let cancelledWaiting = false
  const cancel = (id) => ctx.gh.call(['run', 'cancel', String(id), '--repo', ctx.repo])
  for (;;) {
    const runs = ctx.gh.json(['run', 'list', '--repo', ctx.repo, '--branch', branch, '--limit', '20', '--json', 'databaseId,status,conclusion,headSha,event'])
    run = runs.find((r) => r.headSha === sha && r.event === 'push') ?? null
    if (run?.status === 'completed') break
    if (run?.status === 'waiting' && !cancelledWaiting) {
      cancel(run.databaseId)
      cancelledWaiting = true
    }
    if (ctx.now() >= deadline) {
      if (run) cancel(run.databaseId)
      return { run, jobs: [], timedOut: true, cancelledWaiting }
    }
    await ctx.sleep(ctx.pollMs)
  }
  const jobs = ctx.gh.json(['run', 'view', String(run.databaseId), '--repo', ctx.repo, '--json', 'jobs']).jobs ?? []
  return { run, jobs, timedOut: false, cancelledWaiting }
}

/** Parse marker lines out of a run log: [{ job, fact }]. */
export function parseMarkers(log) {
  const out = []
  for (const line of String(log).split(/\r?\n/)) {
    const m = MARKER_RE.exec(line)
    if (m) out.push({ job: m[1], fact: m[2] })
  }
  return out
}

/** Markers of a finished run; [] when the log cannot be read. */
export function readMarkers(ctx, runId) {
  const r = ctx.gh.call(['run', 'view', String(runId), '--repo', ctx.repo, '--log'])
  return r.code === 0 ? parseMarkers(r.stdout) : []
}

/** How a job ended, from GitHub's job record and the job's `done` marker. */
export function jobOutcome(job, markers) {
  const done = markers.some((m) => m.job === job.name && m.fact === 'done')
  if (done) return 'ran'
  if (job.conclusion === 'cancelled') return 'cancelled'
  if (job.conclusion === 'failure' && (job.steps ?? []).length === 0) return 'refused'
  return 'unknown'
}
