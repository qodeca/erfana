// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What marks a pull request as agent work (operating model v4, finding G28).
 *
 * The `Claude-Session:` line is a label for counting, never proof: anyone with
 * the owner's account can add it or leave it out (plan section 5). It feeds
 * the WIP cap (wip-cap.mjs) and the `agent` label (agent-label.mjs).
 */

/** The label the Agent Label workflow puts on agent PRs. */
export const AGENT_LABEL = 'agent'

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
 * True when the PR's description or one of its commits carries a session
 * line, or the PR has the `agent` label.
 * @param {{ body?: string | null, commits?: Array<string | object>, labels?: Array<string | { name: string }> }} pr
 */
export function isAgentPr(pr) {
  if (hasSessionLine(pr.body)) return true
  if ((pr.commits ?? []).some((c) => hasSessionLine(commitMessage(c)))) return true
  return (pr.labels ?? []).some((l) => labelName(l) === AGENT_LABEL)
}
