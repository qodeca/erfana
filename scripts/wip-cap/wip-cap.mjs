// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * WIP cap check (operating model v4, M0, finding G7; decisions 9 and 48, with
 * the cap value raised to 8 by decision 74).
 *
 * At most CAP agent pull requests may be open at once, drafts included. The
 * oldest CAP open agent PRs pass; every newer one fails until an older one
 * merges or closes. A PR is agent work (agent-work.mjs) when a non-bot
 * account in AGENT_ACCOUNTS opened it (decision 67), its description or one of
 * its commits carries a Claude Code session link or a `Claude-Session:` line,
 * or it has the `agent` label (applied by the Agent Label workflow,
 * agent-label.mjs). That count can be fooled – it is for
 * planning, not security (plan section 5) – so the check fails loud rather
 * than hides.
 *
 *   node scripts/wip-cap/wip-cap.mjs <this-pr-number> [this-pr-commits.json] < prs.json
 *
 * prs.json is the output of
 *   gh pr list --state open --limit 200 --json number,createdAt,body,labels,isDraft,title,author
 * this-pr-commits.json, optional, is a JSON array of this PR's commit messages
 * (`gh api --paginate repos/<repo>/pulls/<n>/commits --jq '.[].commit.message | @json'`
 * wrapped as an array). Listing every PR's commits in one query is too large
 * for GitHub's GraphQL limit, so only this PR's are read; other PRs count
 * through their author, their description or the `agent` label their own run left.
 * Exit 0 = within the cap (or not agent work); exit 1 = over the cap.
 *
 * The other half of decision 48 – at most 1 PR in proof – is the scheduler's
 * admitted cap (M1, finding F15), not this check.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isAgentPr } from './agent-work.mjs'

export { isAgentPr }

export const CAP = 8

/** Return { agent, rank, open, over } for one PR among the open PRs. */
export function evaluate(prs, number, cap = CAP) {
  const agentPrs = prs
    .filter((p) => isAgentPr(p))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number)
  const idx = agentPrs.findIndex((p) => p.number === number)
  if (idx < 0) return { agent: false, rank: 0, open: agentPrs.map((p) => p.number), over: false }
  return { agent: true, rank: idx + 1, open: agentPrs.map((p) => p.number), over: idx + 1 > cap }
}

/** Attach this PR's commit messages to its entry, so its own commits count. */
export function withOwnCommits(prs, number, messages) {
  if (!Array.isArray(messages)) throw new Error('the commits file must hold a JSON array of commit messages')
  return prs.map((p) => (p.number === number ? { ...p, commits: messages } : p))
}

async function main() {
  const number = Number(process.argv[2])
  const commitsFile = process.argv[3]
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  let prs = JSON.parse(raw)
  if (commitsFile) prs = withOwnCommits(prs, number, JSON.parse(readFileSync(commitsFile, 'utf8')))
  const r = evaluate(prs, number)
  if (!r.agent) {
    console.log(`#${number} is not agent work (not from an agent account, no session line, no \`agent\` label); the WIP cap does not apply.`)
    return
  }
  console.log(`Open agent PRs, oldest first (drafts included): ${r.open.map((n) => '#' + n).join(', ')}`)
  console.log(`#${number} is number ${r.rank}; the cap is ${CAP} (decisions 9, 48 and 74).`)
  if (r.over) {
    console.log(`::error::WIP cap reached: ${r.open.length} open agent PRs, cap ${CAP}. Keep this PR as a draft or close it until an older agent PR merges or closes, then re-run this check.`)
    process.exitCode = 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
