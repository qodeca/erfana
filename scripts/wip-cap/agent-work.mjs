// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What marks a pull request as agent work (operating model v4, finding G28;
 * decision 67).
 *
 * A PR is agent work when any one of these holds:
 *   - it was opened by an account in AGENT_ACCOUNTS and not by a bot – the
 *     owner writes no code himself, so every PR from his account is agent work;
 *   - its description or one of its commits carries a Claude Code session link
 *     or a `Claude-Session:` line;
 *   - it has the `agent` label.
 *
 * All three are labels for counting, never proof: anyone with the owner's
 * account can open a PR, add the line or leave it out (plan section 5). They
 * feed the WIP cap (wip-cap.mjs) and the `agent` label (agent-label.mjs).
 */

/** The label the Agent Label workflow puts on agent PRs. */
export const AGENT_LABEL = 'agent'

/**
 * GitHub logins whose non-bot PRs all count as agent work (decision 67).
 * Kept in this file, which the workflows run from the base branch, so a PR
 * cannot change the list it is judged by.
 */
export const AGENT_ACCOUNTS = Object.freeze(['marcinobel'])

/** A Claude Code web session link, or a `Claude-Session:` line at a line start. */
const SESSION = /claude\.ai\/code\/session_|^Claude-Session:/m

/** True when the text carries a session link or a `Claude-Session:` line. */
export function hasSessionLine(text) {
  return SESSION.test(text ?? '')
}

function commitMessage(commit) {
  if (typeof commit === 'string') return commit
  // `gh pr view --json commits` shape.
  return `${commit?.messageHeadline ?? ''}\n\n${commit?.messageBody ?? ''}`
}

function labelName(label) {
  return typeof label === 'string' ? label : label?.name
}

/**
 * The PR author as `{ login, bot }`, from either shape: `gh pr list --json
 * author` gives `author: { login, is_bot }` (a bot's login reads `app/<name>`);
 * the REST API gives `user: { login, type }` (a bot's login ends in `[bot]`).
 */
function prAuthor(pr) {
  const gh = pr.author
  if (gh?.login) return { login: gh.login, bot: gh.is_bot === true || gh.login.startsWith('app/') }
  const rest = pr.user
  if (rest?.login) return { login: rest.login, bot: rest.type === 'Bot' || rest.login.endsWith('[bot]') }
  return null
}

/**
 * True when a non-bot account in `accounts` opened the PR. GitHub logins are
 * case-insensitive, so the comparison is too.
 * @param {{ author?: { login: string, is_bot?: boolean } | null, user?: { login: string, type?: string } | null }} pr
 * @param {readonly string[]} [accounts]
 */
export function isAgentAccountPr(pr, accounts = AGENT_ACCOUNTS) {
  const author = prAuthor(pr)
  if (!author || author.bot) return false
  const login = author.login.toLowerCase()
  return accounts.some((a) => a.toLowerCase() === login)
}

/**
 * True when a non-bot agent account opened the PR, its description or one of
 * its commits carries a session line, or it has the `agent` label.
 * @param {{ body?: string | null, commits?: Array<string | object>, labels?: Array<string | { name: string }>, author?: object | null, user?: object | null }} pr
 * @param {readonly string[]} [accounts]
 */
export function isAgentPr(pr, accounts = AGENT_ACCOUNTS) {
  if (isAgentAccountPr(pr, accounts)) return true
  if (hasSessionLine(pr.body)) return true
  if ((pr.commits ?? []).some((c) => hasSessionLine(commitMessage(c)))) return true
  return (pr.labels ?? []).some((l) => labelName(l) === AGENT_LABEL)
}
