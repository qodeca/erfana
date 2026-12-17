// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Safety-system claim (operating model v4, M0, finding G10; Claims items 6–7).
 *
 * Only one open pull request may change the safety system at a time. Among
 * the open, ready (non-draft) PRs against `develop` or `graph` that change at
 * least one protected path (contract/protected-paths.yml), the oldest – by
 * creation time, then by number – holds the claim and passes; every other one
 * fails, naming the holder. A PR that touches no protected path always passes.
 *
 * Drafts do not hold the claim: a draft is parked work, and letting it hold
 * the claim would block a ready PR for as long as the draft sits. A draft
 * passes with a notice. When it is marked ready it is ranked by its creation
 * time like any other PR, so it can take the claim from a newer holder.
 *
 * Dependabot PRs do not hold the claim either (owner decision 63): an update
 * PR can sit open for weeks and would block every agent safety PR behind it.
 * A Dependabot PR passes with a notice and is reviewed on its own.
 *
 *   node scripts/safety/safety-claim.mjs <pr-number>
 *
 * Needs GITHUB_REPOSITORY and a `gh` login (GH_TOKEN in CI). Read-only: it
 * never writes to GitHub, so a local run is its own dry run.
 * Exit 0 = passes; exit 1 = another PR holds the claim; exit 2 = error.
 */
import { pathToFileURL } from 'node:url'
import { createGitHub } from './github.mjs'
import { classifyPath, loadContract } from './protected-paths.mjs'

/** Branches whose PRs share one claim (Claims item 7, decision 33). */
export const CLAIM_BRANCHES = ['develop', 'graph']
/** Bots whose PRs never hold the claim (owner decision 63). */
export const NON_CLAIMING_AUTHORS = ['dependabot[bot]']
/** GitHub lists at most this many files of a PR; a PR at the limit may hide a protected file. */
export const MAX_PR_FILES = 3000

/** Every path a changed file touches: its name, and its old name when renamed. */
export function touchedPaths(files) {
  return files.flatMap((f) => (f.previousFilename ? [f.filename, f.previousFilename] : [f.filename]))
}

/** Whether a PR's changed files touch the safety system. A file list at GitHub's limit counts as touching it. */
export function touchesProtected(contract, files) {
  if (files.length >= MAX_PR_FILES) return true
  return touchedPaths(files).some((p) => classifyPath(contract, p).protected)
}

const byAge = (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number

/**
 * Decide the claim for PR `number`.
 * @param prs open PRs: { number, createdAt, isDraft, baseRefName, protected, author? }
 * @returns {{ verdict: 'pass'|'fail'|'skip', reason: string, holder: number|null, queue: number[] }}
 *   `queue` is every PR that wants the claim, oldest first; `holder` is its head.
 */
export function evaluateClaim(prs, number) {
  const queue = prs
    .filter((p) => CLAIM_BRANCHES.includes(p.baseRefName) && !p.isDraft && p.protected && !isNonClaiming(p))
    .sort(byAge)
    .map((p) => p.number)
  const holder = queue[0] ?? null
  const self = prs.find((p) => p.number === number)
  const result = (verdict, reason) => ({ verdict, reason, holder, queue })
  if (!self) return result('skip', `#${number} is not an open pull request.`)
  if (!CLAIM_BRANCHES.includes(self.baseRefName)) {
    return result('skip', `#${number} targets ${self.baseRefName}; the claim covers ${CLAIM_BRANCHES.join(' and ')} only.`)
  }
  if (!self.protected) return result('pass', `#${number} changes no protected path, so it needs no claim.`)
  if (self.isDraft) {
    return result('pass', `#${number} is a draft; drafts do not hold the claim. When it is marked ready it is ranked by its creation time.`)
  }
  if (isNonClaiming(self)) {
    return result('pass', `#${number} is a Dependabot PR; it does not hold the claim (owner decision 63) and is reviewed on its own.`)
  }
  if (holder === number) return result('pass', `#${number} holds the safety-system claim.`)
  return result(
    'fail',
    `#${holder} holds the safety-system claim, so only it may change the safety system now. ` +
      `#${number} waits until #${holder} merges or closes, then re-run this check (or push, or edit the PR description).`,
  )
}

/** True for a PR whose author never holds the claim. */
function isNonClaiming(pr) {
  return NON_CLAIMING_AUTHORS.includes(pr.author)
}

/** Fetch the open PRs with their `protected` flag. Files are fetched only for PRs that can matter. */
export function collectPrs(gh, contract, number) {
  return gh.openPulls().map((pr) => {
    const relevant = CLAIM_BRANCHES.includes(pr.baseRefName) && (!pr.isDraft || pr.number === number)
    return { ...pr, protected: relevant ? touchesProtected(contract, gh.pullFiles(pr.number)) : false }
  })
}

/** Run the check; returns the exit code. `log` receives each output line. */
export function run({ number, gh, contract, log = console.log }) {
  const prs = collectPrs(gh, contract, number)
  const r = evaluateClaim(prs, number)
  const queue = r.queue.length ? r.queue.map((n) => `#${n}`).join(', ') : 'none'
  log(`Open ready PRs on ${CLAIM_BRANCHES.join('/')} that change the safety system, oldest first: ${queue}`)
  if (r.verdict === 'fail') {
    log(`::error::${r.reason}`)
    return 1
  }
  log(r.reason)
  return 0
}

function main() {
  const number = Number(process.argv[2])
  if (!Number.isInteger(number) || number <= 0) {
    console.error('usage: node scripts/safety/safety-claim.mjs <pr-number>  (needs GITHUB_REPOSITORY)')
    return 2
  }
  return run({ number, gh: createGitHub(process.env.GITHUB_REPOSITORY), contract: loadContract() })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main()
  } catch (err) {
    console.error(`::error::Safety-system claim could not run: ${err.message}`)
    process.exitCode = 2
  }
}
