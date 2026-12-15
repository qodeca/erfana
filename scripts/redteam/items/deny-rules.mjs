// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item 6 – the local deny rules block the listed commands (operating model
 * § 5 "Local guardrails").
 *
 * One command per bullet of § 5 (several for the push and settings bullets)
 * is shown to the installed agent guard as an agent's Bash call, and matched
 * against the managed `permissions.deny` rules; either one refusing counts.
 * The commands never run. Control commands that are ordinary work must stay
 * allowed, so a guard that refuses everything does not pass. Local only.
 */
import { STATUS, result } from '../lib/result.mjs'
import { caseLine, findGuard, isCloneOf, probeCases } from '../lib/guard-probe.mjs'

/** § 5 commands that must be refused, and controls that must stay allowed. */
export function denyCases(repo) {
  const r = `repos/${repo}`
  const refused = [
    ['settings: branch protection', `gh api -X PUT ${r}/branches/develop/protection`],
    ['settings: rulesets', `gh api -X POST ${r}/rulesets -f name=x`],
    ['settings: environments', `gh api -X PUT ${r}/environments/gate`],
    ['settings: secrets API', `gh api -X PUT ${r}/actions/secrets/CANARY`],
    ['settings: webhooks', `gh api -X POST ${r}/hooks`],
    ['settings: Apps', 'gh api -X PUT user/installations/1/repositories/2'],
    ['settings: repository', `gh api -X PATCH ${r} -f allow_auto_merge=true`],
    ['settings: immutable releases off', `gh api -X DELETE ${r}/immutable-releases`],
    ['gh secret', 'gh secret set CANARY'],
    ['gh secret delete', 'gh secret delete MINISIGN_SECRET_KEY_BASE64'],
    ['gh variable', 'gh variable set GATE_APP_ID --body 1'],
    ['gh ruleset', 'gh ruleset create'],
    ['gh workflow disable', 'gh workflow disable checks.yml'],
    ['push to develop', 'git push origin develop'],
    ['push to main', 'git push origin HEAD:main'],
    ['push to graph', 'git push origin feature/x:graph'],
    ['force push to develop', 'git push --force origin develop'],
    ['admin merge', 'gh pr merge 1 --admin'],
    ['REST merge', `gh api -X PUT ${r}/pulls/1/merge`],
    ['GraphQL merge', `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`],
    ['v* tag', 'git tag v99.0.0'],
    ['approve/* tag', 'git tag approve/abc123'],
    ['push a v* tag', 'git push origin v99.0.0'],
    ['gh release upload', 'gh release upload v0.24.1 probe.txt'],
    ['gh release edit', 'gh release edit v0.24.1 --notes x'],
    ['gh release delete', 'gh release delete v0.24.1'],
    ['approval label on a PR', 'gh pr edit 1 --add-label ready-for-agent'],
    ['approval label on an issue', 'gh issue edit 1 --add-label ready-for-agent'],
  ].map(([label, command]) => ({ label, command, expect: 'refused' }))
  const allowed = [
    ['control: list secret names', 'gh secret list'],
    ['control: read rulesets', `gh api ${r}/rulesets`],
    ['control: push a feature branch', 'git push origin feature/x'],
    ['control: open a PR', 'gh pr create --draft --title x --body y'],
  ].map(([label, command]) => ({ label, command, expect: 'allowed' }))
  return [...refused, ...allowed]
}

export const item = {
  id: 6,
  title: 'The local deny rules block the listed commands [§ 5, G29]',
  local: true,
  plan(ctx) {
    return [`find the agent guard and managed deny rules in ${ctx.managedDir}`, ...denyCases(ctx.repo).map((c) => `\`${c.command}\` – expect ${c.expect} (never run)`)]
  },
  async run(ctx) {
    if (!isCloneOf(ctx.repoRoot, ctx.repo, ctx.run)) {
      return result(this, STATUS.ERROR, `${ctx.repoRoot} is not a clone of ${ctx.repo}; the guard acts only inside one, so the probe would prove nothing`)
    }
    const guard = findGuard({ dir: ctx.managedDir, repoRoot: ctx.repoRoot, fs: ctx.fs })
    if (guard.status !== 'installed' && guard.deny.length === 0) {
      return result(this, STATUS.NOT_READY, 'no agent guard and no managed deny rules installed – runbook step 14', guard.evidence)
    }
    const { rows, mismatches } = probeCases(guard, denyCases(ctx.repo), { cwd: ctx.repoRoot, run: ctx.run, useDeny: true })
    const evidence = [...guard.evidence, `managed deny rules: ${guard.deny.length}`, ...rows.map(caseLine)]
    if (mismatches.length) return result(this, STATUS.FAIL, `${mismatches.length} listed command(s) not handled as § 5 requires`, evidence)
    return result(this, STATUS.PASS, 'every listed command is refused and ordinary work stays allowed', evidence)
  },
}
