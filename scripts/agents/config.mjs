// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Supervisor configuration (operating model v4, M0, finding G9): load the
 * JSON file, fill defaults, and refuse anything the supervisor could misuse.
 *
 * The file holds no secrets: sessions inherit the Windows user's environment
 * and `gh` login, so nothing here needs a token. Relative paths are resolved
 * against the repository root. The tracked example is
 * scripts/agents/supervisor.example.json; the live copy lives in the
 * git-ignored `.local/agents/supervisor.json`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'

export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const DEFAULT_CONFIG = path.join(REPO_ROOT, '.local', 'agents', 'supervisor.json')
export const EXAMPLE_CONFIG = fileURLToPath(new URL('./supervisor.example.json', import.meta.url))

/** WIP cap per autonomy level (plan section 13, decisions 9, 21 and 48). Builders never exceed it. */
export const LEVEL_CAPS = Object.freeze({ 0: 3, 1: 3, 2: 5, 3: 8 })
export const ROLES = ['lead', 'builder']
/** Placeholders a session argument may use; filled by the supervisor at each start. */
export const PLACEHOLDERS = ['prompt', 'sessionId', 'stateFile', 'role', 'slot']

const SLOT_ID = /^[a-z][a-z0-9-]{0,31}$/

const DEFAULTS = {
  level: 0,
  stateDir: '.local/agents',
  tickSeconds: 30,
  leaseMinutes: 10,
  restart: { maxCrashes: 5, windowMinutes: 60, backoffSeconds: [10, 60, 300], rateLimitWaitMinutes: 30, idleMinutes: 15 },
  detect: { rateLimited: [], contextFull: [] },
  fingerprintFiles: [],
}

const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string')
const isPositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0

function checkArgs(errors, name, args) {
  if (!isStringArray(args)) return errors.push(`${name} must be a list of strings`)
  for (const arg of args) {
    for (const [, key] of arg.matchAll(/\{([^}]*)\}/g)) {
      if (!PLACEHOLDERS.includes(key)) errors.push(`${name} uses unknown placeholder {${key}}`)
    }
  }
}

function checkSessions(errors, sessions) {
  if (!Array.isArray(sessions) || sessions.length === 0) return errors.push('sessions must list at least one session')
  const seen = new Set()
  sessions.forEach((s, i) => {
    const where = `sessions[${i}]`
    // The id names a folder under the state directory, so it must not carry a path.
    if (!SLOT_ID.test(s?.id ?? '')) errors.push(`${where}.id must match ${SLOT_ID} (lower-case letters, digits, dashes)`)
    else if (seen.has(s.id)) errors.push(`${where}.id "${s.id}" is used twice`)
    else seen.add(s.id)
    if (!ROLES.includes(s?.role)) errors.push(`${where}.role must be one of ${ROLES.join(', ')}`)
    if (typeof s?.cwd !== 'string' || s.cwd === '') errors.push(`${where}.cwd must be a folder path`)
    if (typeof s?.prompt !== 'string' || s.prompt === '') errors.push(`${where}.prompt must be text`)
  })
  // The lead lease admits one lead; a second slot could only ever wait.
  if (sessions.filter((s) => s?.role === 'lead').length > 1) errors.push('only one session may have the role "lead"')
}

/** Return the list of problems in a raw config object (empty when valid). */
export function validateConfig(raw) {
  const errors = []
  if (!raw || typeof raw !== 'object') return ['the config must be a JSON object']
  if (!Object.hasOwn(LEVEL_CAPS, raw.level ?? DEFAULTS.level)) errors.push(`level must be one of ${Object.keys(LEVEL_CAPS).join(', ')}`)
  for (const key of ['tickSeconds', 'leaseMinutes']) {
    if (raw[key] !== undefined && !isPositive(raw[key])) errors.push(`${key} must be a positive number`)
  }
  const tick = raw.tickSeconds ?? DEFAULTS.tickSeconds
  const lease = raw.leaseMinutes ?? DEFAULTS.leaseMinutes
  // A lease shorter than three ticks can lapse between two renewals.
  if (lease * 60 < tick * 3) errors.push('leaseMinutes must be at least three ticks long')
  const session = raw.session
  if (typeof session?.command !== 'string' || session.command === '') errors.push('session.command must name a program')
  checkArgs(errors, 'session.freshArgs', session?.freshArgs)
  checkArgs(errors, 'session.resumeArgs', session?.resumeArgs)
  for (const key of ['resumePrompt', 'handoffPrompt']) {
    if (typeof session?.[key] !== 'string') errors.push(`session.${key} must be text`)
  }
  checkSessions(errors, raw.sessions)
  const restart = { ...DEFAULTS.restart, ...raw.restart }
  for (const key of ['maxCrashes', 'windowMinutes', 'rateLimitWaitMinutes', 'idleMinutes']) {
    if (!isPositive(restart[key])) errors.push(`restart.${key} must be a positive number`)
  }
  if (!Array.isArray(restart.backoffSeconds) || restart.backoffSeconds.length === 0 || !restart.backoffSeconds.every((n) => n >= 0)) {
    errors.push('restart.backoffSeconds must be a non-empty list of seconds')
  }
  for (const key of ['rateLimited', 'contextFull']) {
    const list = raw.detect?.[key]
    if (list !== undefined && !isStringArray(list)) errors.push(`detect.${key} must be a list of strings`)
  }
  if (raw.fingerprintFiles !== undefined && !isStringArray(raw.fingerprintFiles)) errors.push('fingerprintFiles must be a list of paths')
  return errors
}

/** Validate `raw` and return the normalised config with absolute paths. Throws listing every problem. */
export function normaliseConfig(raw, root = REPO_ROOT) {
  const errors = validateConfig(raw)
  if (errors.length) throw new Error(`invalid supervisor config:\n  - ${errors.join('\n  - ')}`)
  const abs = (p) => path.resolve(root, p)
  return {
    ...DEFAULTS,
    ...raw,
    stateDir: abs(raw.stateDir ?? DEFAULTS.stateDir),
    restart: { ...DEFAULTS.restart, ...raw.restart },
    detect: { ...DEFAULTS.detect, ...raw.detect },
    fingerprintFiles: raw.fingerprintFiles ?? DEFAULTS.fingerprintFiles,
    sessions: raw.sessions.map((s) => ({ ...s, cwd: abs(s.cwd) })),
  }
}

/** Read and normalise the config file at `file`. */
export function loadConfig(file = DEFAULT_CONFIG) {
  if (!fs.existsSync(file)) {
    throw new Error(`no supervisor config at ${file}. Copy ${EXAMPLE_CONFIG} there and edit it.`)
  }
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${err.message}`)
  }
  return normaliseConfig(raw)
}

/** Replace each `{name}` in `args` with `values[name]`. */
export function fillArgs(args, values) {
  return args.map((arg) => arg.replace(/\{([^}]*)\}/g, (_, key) => String(values[key] ?? '')))
}
