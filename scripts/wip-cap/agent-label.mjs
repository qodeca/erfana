// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Agent label (operating model v4, M0, finding G28; decision 67): put the
 * `agent` label on a pull request that is agent work – opened by a non-bot
 * account in AGENT_ACCOUNTS, or carrying a `Claude-Session:` line or a Claude
 * Code session link in its description or commits – so the WIP cap and later
 * counts (escapes per session, spend per role) see it without reading every
 * PR's commits. The label and the WIP cap use the same rules (agent-work.mjs).
 *
 * A label for counting, never proof (plan section 5). It is only ever added:
 * removing it is a person's call, and a PR that is not otherwise agent work
 * keeps a label someone put on by hand.
 *
 *   GITHUB_REPOSITORY=owner/repo node scripts/wip-cap/agent-label.mjs <pr-number>
 *
 * With IS_FORK=true the token is read-only, so the decision is logged and no
 * label is written. Exit 0 unless a GitHub call fails.
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { AGENT_LABEL, hasSessionLine, isAgentAccountPr } from './agent-work.mjs'

const LABEL_COLOR = 'c5def5'
/** GitHub refuses a label description over 100 characters. */
export const LABEL_DESCRIPTION = 'Agent work: agent account, Claude-Session line or session link (counts, not proof)'

/** Run `gh` with `args` (and optional stdin); return stdout. Throws on a non-zero exit. */
export function runGh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'inherit'] })
}

function lines(text) {
  return text.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
}

/** The REST calls this script makes; `run` is injectable so tests never touch GitHub. */
export function createGitHub(repo, run = runGh) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) throw new Error(`bad repository name ${JSON.stringify(repo)}`)
  return {
    /** { body, labels: string[], user: { login, type } } of one PR. */
    pull(number) {
      const jq = '{body, labels: [.labels[].name], user: {login: .user.login, type: .user.type}} | @json'
      return JSON.parse(run(['api', `repos/${repo}/pulls/${number}`, '--jq', jq]))
    },
    /** Commit messages of one PR (GitHub lists at most 250). */
    commitMessages(number) {
      return lines(run(['api', '--paginate', `repos/${repo}/pulls/${number}/commits?per_page=100`, '--jq', '.[] | .commit.message | @json']))
    },
    labelNames() {
      return lines(run(['api', '--paginate', `repos/${repo}/labels?per_page=100`, '--jq', '.[] | .name | @json']))
    },
    createLabel(name) {
      run(['api', '-X', 'POST', `repos/${repo}/labels`, '--input', '-'], JSON.stringify({ name, color: LABEL_COLOR, description: LABEL_DESCRIPTION }))
    },
    addLabel(number, name) {
      run(['api', '-X', 'POST', `repos/${repo}/issues/${number}/labels`, '--input', '-'], JSON.stringify({ labels: [name] }))
    },
  }
}

/** Create the label unless it exists; a parallel run creating it first is not an error. */
function ensureLabel(gh) {
  if (gh.labelNames().includes(AGENT_LABEL)) return
  try {
    gh.createLabel(AGENT_LABEL)
  } catch (err) {
    if (!gh.labelNames().includes(AGENT_LABEL)) throw err
  }
}

/**
 * Decide and, unless `dryRun`, apply. Returns one of
 * 'not-agent' | 'already-labelled' | 'labelled' | 'would-label'.
 */
export function labelPull(gh, number, { dryRun = false } = {}) {
  const pr = gh.pull(number)
  // Cheapest first: the author and description need no further call.
  const marked = isAgentAccountPr(pr) || hasSessionLine(pr.body) || gh.commitMessages(number).some(hasSessionLine)
  if (!marked) return 'not-agent'
  if (pr.labels.includes(AGENT_LABEL)) return 'already-labelled'
  if (dryRun) return 'would-label'
  ensureLabel(gh)
  gh.addLabel(number, AGENT_LABEL)
  return 'labelled'
}

const MESSAGES = {
  'not-agent': (n) => `#${n}: not from an agent account, and no Claude-Session line or session link in the description or commits; no label added.`,
  'already-labelled': (n) => `#${n} already has the \`${AGENT_LABEL}\` label.`,
  labelled: (n) => `#${n}: added the \`${AGENT_LABEL}\` label.`,
  'would-label': (n) => `#${n} is agent work, but a fork PR's token is read-only; no label added.`,
}

function main() {
  const number = Number(process.argv[2])
  if (!Number.isInteger(number) || number <= 0) throw new Error(`usage: agent-label.mjs <pr-number> (got ${JSON.stringify(process.argv[2])})`)
  const gh = createGitHub(process.env.GITHUB_REPOSITORY)
  const result = labelPull(gh, number, { dryRun: process.env.IS_FORK === 'true' })
  console.log(MESSAGES[result](number))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
