// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the supervisor does when a session ends (operating model v4, M0,
 * finding G9: "Crashes, full context, rate limits: the supervisor restarts
 * the session from its saved state"). Pure functions; no I/O and no clock.
 *
 * A session reports how it ended through its saved-state file (the path is
 * in ERFANA_AGENT_STATE):
 *
 *   { "status": "working" | "waiting" | "done" | "context-full" | "rate-limited",
 *     "wakeAt": "<ISO time>",   // waiting: when to wake it (the timer wake-up)
 *     "retryAt": "<ISO time>",  // rate-limited: when the limit resets
 *     "pr": 123,                // the PR it works on, if any
 *     "safetySystem": true,     // that PR changes a protected path (tier 3)
 *     "note": "one line for the next session" }
 *
 * A session that dies before it can write – a crash, or a limit that kills
 * it – is classified from its exit code and the tail of its output, matched
 * against the `detect` patterns in the config.
 */

/** How a session ended. */
export const ENDINGS = ['crash', 'rate-limited', 'context-full', 'waiting', 'done', 'lease-lost', 'stopped']

const matchesAny = (text, patterns) => patterns.some((p) => text.toLowerCase().includes(p.toLowerCase()))

/**
 * Classify a session's end.
 * @param {{ code: number|null, killedFor?: string, state?: object|null, tail?: string, detect: { rateLimited: string[], contextFull: string[] } }} end
 */
export function classifyEnd({ code, killedFor, state, tail = '', detect }) {
  if (killedFor === 'lease-lost' || killedFor === 'stopped') return killedFor
  const status = state?.status
  if (status === 'rate-limited' || status === 'context-full') return status
  if (matchesAny(tail, detect.rateLimited)) return 'rate-limited'
  if (matchesAny(tail, detect.contextFull)) return 'context-full'
  if (code !== 0) return 'crash'
  if (status === 'done') return 'done'
  // A clean exit without a final word: continue the same session later.
  return 'waiting'
}

const at = (iso, fallback) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? t : fallback
}

/**
 * Decide the next start of a slot.
 * @param {string} ending one of ENDINGS
 * @param {object|null} state the session's saved state
 * @param {number[]} crashes earlier crash times (ms), this one excluded
 * @param {number} now ms
 * @param {object} restart the config's `restart` block
 * @param {number} tickMs
 * @returns {{ action: 'resume'|'fresh'|'give-up'|'none', at: number, reason: string, crashes: number[] }}
 */
export function nextStart(ending, state, crashes, now, restart, tickMs) {
  const windowMs = restart.windowMinutes * 60_000
  const recent = crashes.filter((t) => now - t < windowMs)
  const plan = (action, when, reason, list = recent) => ({ action, at: when, reason, crashes: list })
  switch (ending) {
    case 'stopped':
      return plan('none', now, 'stopped by the supervisor')
    case 'lease-lost':
      return plan('resume', now + tickMs, 'another session holds the lead lease; waiting for it to free')
    case 'rate-limited': {
      const when = Math.max(now, at(state?.retryAt, now + restart.rateLimitWaitMinutes * 60_000))
      return plan('resume', when, `rate-limited; resuming at ${new Date(when).toISOString()}`)
    }
    case 'context-full':
      return plan('fresh', now, 'context full; starting a fresh session from the saved state')
    case 'done':
      return plan('fresh', now + restart.idleMinutes * 60_000, 'finished; a fresh session starts after the idle wait')
    case 'waiting': {
      const when = Math.max(now, at(state?.wakeAt, now + restart.idleMinutes * 60_000))
      return plan('resume', when, `waiting; waking at ${new Date(when).toISOString()}`)
    }
    default: {
      const list = [...recent, now]
      if (list.length > restart.maxCrashes) {
        return plan('give-up', now, `crashed ${list.length} times in ${restart.windowMinutes} minutes; giving up on this slot`, list)
      }
      const backoff = restart.backoffSeconds[Math.min(list.length - 1, restart.backoffSeconds.length - 1)] * 1000
      return plan('resume', now + backoff, `crashed (${list.length} in the window); resuming in ${backoff / 1000} s`, list)
    }
  }
}

/**
 * Which configured sessions may run at the level: the lead, plus builders up
 * to the level's WIP cap (plan section 13). The rest are listed as skipped.
 */
export function planSlots(sessions, cap) {
  const run = []
  const skipped = []
  let builders = 0
  for (const s of sessions) {
    if (s.role === 'builder' && builders >= cap) {
      skipped.push({ id: s.id, reason: `the level's WIP cap is ${cap} builders` })
      continue
    }
    if (s.role === 'builder') builders += 1
    run.push(s)
  }
  return { run, skipped }
}
