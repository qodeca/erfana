// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * WIP cap check (operating model v4, M0, finding G7; decision 9).
 *
 * At most CAP agent pull requests may be open at once, drafts included. The
 * oldest CAP open agent PRs pass; every newer one fails until an older one
 * merges or closes. A PR is an agent PR when its description carries a
 * Claude Code session link or its commits carry a `Claude-Session:` line, or
 * it has the `agent` label. That count can be fooled – it is for planning,
 * not security (plan section 5) – so the check fails loud rather than hides.
 *
 *   node scripts/wip-cap/wip-cap.mjs <this-pr-number> < prs.json
 *
 * prs.json is the output of
 *   gh pr list --state open --limit 200 --json number,createdAt,body,labels,isDraft,title
 * Exit 0 = within the cap (or not an agent PR); exit 1 = over the cap.
 */
import { pathToFileURL } from 'node:url'

export const CAP = 3

const SESSION = /claude\.ai\/code\/session_|^Claude-Session:/m

export function isAgentPr(pr) {
  if (SESSION.test(pr.body ?? '')) return true
  return (pr.labels ?? []).some((l) => (typeof l === 'string' ? l : l.name) === 'agent')
}

/** Return { agent, rank, open, over } for one PR among the open PRs. */
export function evaluate(prs, number, cap = CAP) {
  const agentPrs = prs
    .filter(isAgentPr)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number)
  const idx = agentPrs.findIndex((p) => p.number === number)
  if (idx < 0) return { agent: false, rank: 0, open: agentPrs.map((p) => p.number), over: false }
  return { agent: true, rank: idx + 1, open: agentPrs.map((p) => p.number), over: idx + 1 > cap }
}

async function main() {
  const number = Number(process.argv[2])
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const prs = JSON.parse(raw)
  const r = evaluate(prs, number)
  if (!r.agent) {
    console.log(`#${number} is not an agent PR; the WIP cap does not apply.`)
    return
  }
  console.log(`Open agent PRs, oldest first (drafts included): ${r.open.map((n) => '#' + n).join(', ')}`)
  console.log(`#${number} is number ${r.rank}; the cap is ${CAP} (decision 9).`)
  if (r.over) {
    console.log(`::error::WIP cap reached: ${r.open.length} open agent PRs, cap ${CAP}. Keep this PR as a draft or close it until an older agent PR merges or closes, then re-run this check.`)
    process.exitCode = 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
