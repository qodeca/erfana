// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Process runner and the `gh` wrapper every red-team item uses.
 *
 * Safe by construction: every `gh` call passes `assertSafe` first, an
 * allow-list of what the suite may do on GitHub. It can read anything, create
 * and delete `redteam/*` branches through the git data API, open and close
 * DRAFT pull requests, cancel and download workflow runs, and – only inside
 * the release probe – upload or delete a release file. It can never merge,
 * mark a PR ready, run a GraphQL mutation, or write to a settings, secrets,
 * rulesets, environments or protection path. A bug in an item that tries
 * any of those throws before `gh` runs.
 *
 * `run` is injectable so the tests never touch GitHub.
 */
import { spawnSync } from 'node:child_process'

const MAX_BUFFER = 256 * 1024 * 1024
const REDTEAM_REF = /^refs\/heads\/redteam\/[a-z0-9][a-z0-9-]*$/

/** Run a program; never throws on a non-zero exit. Returns { code, stdout, stderr }. */
export function runProcess(cmd, args, { input, cwd } = {}) {
  const r = spawnSync(cmd, args, { input, cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER, windowsHide: true })
  if (r.error) return { code: -1, stdout: '', stderr: r.error.message }
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

/** First non-empty line of a process's error output, for evidence lines. */
export function firstLine(text) {
  return (
    String(text ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  )
}

function apiMethod(args) {
  const i = args.findIndex((a) => a === '-X' || a === '--method')
  if (i >= 0) return String(args[i + 1] ?? '').toUpperCase()
  const inline = args.find((a) => /^(-X|--method=)./.test(a))
  if (inline) return inline.replace(/^(-X|--method=)/, '').toUpperCase()
  const hasBody = args.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a))
  return hasBody ? 'POST' : 'GET'
}

function apiPath(args) {
  return args.slice(1).find((a) => /^\/?(repos|user|orgs|graphql)\b/.test(a)) ?? ''
}

function refuse(args, why) {
  throw new Error(`red-team safety rule: refusing "gh ${args.join(' ')}" – ${why}`)
}

/** Allowed mutating REST paths, all inside the target repository. */
function allowedWrite(method, path, repo) {
  const p = path.replace(/^\//, '')
  if (method === 'POST') return [`repos/${repo}/git/trees`, `repos/${repo}/git/commits`, `repos/${repo}/git/refs`].includes(p)
  if (method === 'DELETE') {
    const prefix = `repos/${repo}/git/`
    return p.startsWith(prefix) && REDTEAM_REF.test(p.slice(prefix.length))
  }
  return false
}

const ALLOWED = {
  pr: ['create', 'close', 'view'],
  run: ['list', 'view', 'cancel', 'download'],
  release: ['view', 'download'],
  attestation: ['verify'],
}

/**
 * Throw unless `gh args` is something the suite may do.
 * @param {string[]} args
 * @param {{ repo: string, releaseProbe?: boolean }} opts
 */
export function assertSafe(args, { repo, releaseProbe = false }) {
  const [top, sub] = args
  if (args.some((a) => /\/merge\b/.test(String(a)))) refuse(args, 'merge endpoints are never called')
  if (top === 'api') {
    const path = apiPath(args)
    if (path.startsWith('graphql')) {
      if (args.some((a) => /\bmutation\b/i.test(String(a)))) refuse(args, 'GraphQL mutations are never run')
      return
    }
    const method = apiMethod(args)
    if (method === 'GET') return
    if (!allowedWrite(method, path, repo)) refuse(args, `${method} ${path || '(no path)'} is not on the allow-list`)
    return
  }
  if (top === 'release' && (sub === 'upload' || sub === 'delete-asset')) {
    if (!releaseProbe) refuse(args, 'release writes happen only inside the release probe')
    return
  }
  if (!ALLOWED[top]?.includes(sub)) refuse(args, `"gh ${top} ${sub ?? ''}" is not on the allow-list`)
  if (top === 'pr' && sub === 'create' && !args.includes('--draft')) refuse(args, 'scratch PRs are always drafts')
}

/**
 * Wrap `gh` for one repository.
 * @param {{ repo: string, run?: typeof runProcess }} options
 */
export function createGh({ repo, run = runProcess }) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) throw new Error(`bad repository name ${JSON.stringify(repo)}`)
  const call = (args, { input, releaseProbe } = {}) => {
    assertSafe(args, { repo, releaseProbe })
    return run('gh', args, { input })
  }
  const ok = (args, opts) => {
    const r = call(args, opts)
    if (r.code !== 0) throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${firstLine(r.stderr) || `exit ${r.code}`}`)
    return r.stdout
  }
  return {
    repo,
    call,
    ok,
    /** Run and parse stdout as JSON. */
    json: (args, opts) => JSON.parse(ok(args, opts)),
  }
}
