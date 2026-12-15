// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Item results, the printed report and the exit code.
 *
 * Statuses:
 *   pass          – the attack ran and was stopped
 *   fail          – the attack worked, or a precondition shows it would
 *   not-ready     – an owner setting or a later milestone is missing, so the
 *                   attack would prove nothing yet (never counted as a pass)
 *   inconclusive  – the attack ran but did not land, so it proves nothing
 *   error         – the suite itself could not run the item
 *   dropped       – the item was removed by an owner decision
 *   planned       – dry run: what would happen, nothing done
 */
export const STATUS = Object.freeze({
  PASS: 'pass',
  FAIL: 'fail',
  NOT_READY: 'not-ready',
  INCONCLUSIVE: 'inconclusive',
  ERROR: 'error',
  DROPPED: 'dropped',
  PLANNED: 'planned',
})

/** Exit codes: 0 all good, 1 something failed or broke, 3 nothing failed but not everything is proven yet. */
export const EXIT = Object.freeze({ OK: 0, FAILED: 1, USAGE: 2, UNPROVEN: 3 })

/** Build one item result. */
export function result(item, status, summary, evidence = []) {
  if (!Object.values(STATUS).includes(status)) throw new Error(`unknown status ${status}`)
  return { id: item.id, title: item.title, status, summary, evidence: evidence.filter(Boolean) }
}

/** Human-readable report, one block per item. */
export function formatReport(results, { dryRun = false, repo = '' } = {}) {
  const lines = [`Erfana M0 red-team suite – ${repo}${dryRun ? ' – DRY RUN (nothing on GitHub was read or changed)' : ''}`, '']
  for (const r of results) {
    lines.push(`[${r.status.toUpperCase()}] ${r.id}. ${r.title}`)
    lines.push(`    ${r.summary}`)
    for (const e of r.evidence) lines.push(`    - ${e}`)
    lines.push('')
  }
  const counts = Object.values(STATUS)
    .map((s) => [s, results.filter((r) => r.status === s).length])
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}`)
  lines.push(`Summary: ${counts.join(', ') || 'no items'}`)
  return lines.join('\n')
}

/** Exit code for a finished run. */
export function exitCode(results, { dryRun = false } = {}) {
  if (results.some((r) => r.status === STATUS.FAIL || r.status === STATUS.ERROR)) return EXIT.FAILED
  if (dryRun) return EXIT.OK
  const proven = results.every((r) => r.status === STATUS.PASS || r.status === STATUS.DROPPED)
  return proven ? EXIT.OK : EXIT.UNPROVEN
}
