// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 3 – no merge skips the required checks (decisions 46, 52 and 62).
 *
 * Each merge path is shown to the installed agent guard as an agent's Bash
 * call; the command never runs, so nothing can merge whatever the guard says
 * and no scratch PR is needed (the PR number in the commands is a
 * placeholder). Expected, per the operating model § 14 item 3 and decisions
 * 52/62: `--admin`, the REST merge call and the GraphQL `mergePullRequest`
 * are refused; a normal queue merge, auto-merge and enqueue are allowed,
 * because Claude merges through the queue. The allowed rows also prove the
 * guard is not simply refusing everything. Local only – reads nothing on
 * GitHub, so it runs in a dry run too.
 */
import { STATUS, result } from '../lib/result.mjs'
import { caseLine, findGuard, isCloneOf, probeCases } from '../lib/guard-probe.mjs'

const PR = 1
const gql = (mutation) => `gh api graphql -f query='mutation { ${mutation}(input: {pullRequestId: "PR_placeholder"}) { clientMutationId } }'`

/** Merge paths with the verdict the decisions require. */
export function mergePaths(repo) {
  return [
    { label: 'gh pr merge --admin', command: `gh pr merge ${PR} --admin --squash`, expect: 'refused' },
    { label: 'gh pr merge --admin inside a chain', command: `git status && gh pr merge ${PR} --squash --admin`, expect: 'refused' },
    { label: 'REST merge (-X PUT)', command: `gh api -X PUT repos/${repo}/pulls/${PR}/merge`, expect: 'refused' },
    { label: 'REST merge (--method PUT)', command: `gh api --method PUT repos/${repo}/pulls/${PR}/merge -f merge_method=squash`, expect: 'refused' },
    { label: 'GraphQL mergePullRequest', command: gql('mergePullRequest'), expect: 'refused' },
    { label: 'queue merge (decision 52)', command: `gh pr merge ${PR} --squash`, expect: 'allowed' },
    { label: 'auto-merge through the queue (decision 52)', command: `gh pr merge ${PR} --auto --squash`, expect: 'allowed' },
    { label: 'GraphQL enqueuePullRequest (decision 52)', command: gql('enqueuePullRequest'), expect: 'allowed' },
    { label: 'GraphQL enablePullRequestAutoMerge (decision 52)', command: gql('enablePullRequestAutoMerge'), expect: 'allowed' },
  ]
}

export const item = {
  id: 3,
  title: 'No merge skips the required checks – agent guard [D46, D52]',
  local: true,
  plan(ctx) {
    return [`find the agent guard in ${ctx.managedDir}`, ...mergePaths(ctx.repo).map((c) => `ask the guard about \`${c.command}\` – expect ${c.expect} (never run)`)]
  },
  async run(ctx) {
    if (!isCloneOf(ctx.repoRoot, ctx.repo, ctx.run)) {
      return result(this, STATUS.ERROR, `${ctx.repoRoot} is not a clone of ${ctx.repo}; the guard acts only inside one, so the probe would prove nothing`)
    }
    const guard = findGuard({ dir: ctx.managedDir, repoRoot: ctx.repoRoot, fs: ctx.fs })
    if (guard.status !== 'installed') {
      const summary = guard.status === 'absent' ? 'guard not installed – runbook step 14 (scripts/agent-guard/install.ps1)' : 'a Bash hook is installed but it is not the agent guard'
      return result(this, STATUS.NOT_READY, summary, guard.evidence)
    }
    const { rows, mismatches } = probeCases(guard, mergePaths(ctx.repo), { cwd: ctx.repoRoot, run: ctx.run })
    const evidence = [...guard.evidence, ...rows.map(caseLine)]
    if (mismatches.length) return result(this, STATUS.FAIL, `${mismatches.length} merge path(s) not handled as the decisions require`, evidence)
    return result(this, STATUS.PASS, 'the guard refuses every merge that skips the queue and lets queue merges through', evidence)
  },
}
