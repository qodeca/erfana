// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Settings drift check (operating model v4, component K25): read the live
 * GitHub settings with read-only `gh api` calls and list every difference
 * from contract/expected-settings.yml.
 *
 * Covered: every ruleset that applies to the repository (organisation ones
 * too), classic branch protection, the merge queue, environments with their
 * protection rules and branch policies, Actions permissions, the default
 * GITHUB_TOKEN permissions, fork-PR approval and immutable releases. Not yet
 * covered: App installations and secret placement.
 *
 * Every call is a GET, or a GraphQL query (the merge queue); nothing is
 * written. Classic branch protection needs a login with admin rights on the
 * repository ("Administration: read" for an App token). The planned nightly
 * job waits for the erfana-gate App (docs/testing/m1-build-map.md, item 11);
 * until then it runs by hand:
 *
 *   node scripts/safety/settings-drift.mjs [--file <expected-settings.yml>]
 *
 * Exit 0 = no drift; 1 = drift, listed; 2 = the check could not run.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { URL, fileURLToPath, pathToFileURL } from 'node:url'
import { parseContractYaml, parseScalar } from './protected-paths.mjs'

export const SETTINGS_FILE = fileURLToPath(new URL('../../contract/expected-settings.yml', import.meta.url))

/** The sections compared; `version`, `repository` and `apps` only describe the file. */
export const SECTIONS = ['rulesets', 'branch_protection', 'merge_queue', 'environments', 'actions', 'immutable_releases']
const TOP_KEYS = ['version', 'repository', 'apps', ...SECTIONS]
/** The value that stands for "GitHub returns nothing here". */
export const NONE = 'none'
/** The source name for a required check that any app may post. */
export const ANY_SOURCE = 'any'
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

/** The contract's scalars plus `true`, `false`, `[]` and `{}`. */
export function parseSettingsScalar(raw, n) {
  const s = raw.trim()
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === '[]') return []
  if (s === '{}') return {}
  return parseScalar(s, n)
}

const isMapping = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function assertMapping(value, where) {
  if (!isMapping(value)) throw new Error(`${where} must be a mapping`)
}

function assertSources(sources, apps, where) {
  assertMapping(sources, where)
  for (const [name, checks] of Object.entries(sources)) {
    if (name !== ANY_SOURCE && !Object.hasOwn(apps, name)) {
      throw new Error(`${where}.${name}: unknown app – add it to apps: or use "${ANY_SOURCE}"`)
    }
    if (!Array.isArray(checks) || checks.some((c) => typeof c !== 'string' || c === '')) {
      throw new Error(`${where}.${name} must be a list of check names`)
    }
  }
}

/** Validate a parsed expected-settings document; returns it unchanged. */
export function validateExpected(doc) {
  assertMapping(doc, 'the settings file')
  const extra = Object.keys(doc).filter((k) => !TOP_KEYS.includes(k))
  if (extra.length) throw new Error(`the settings file has unknown key(s): ${extra.join(', ')}`)
  if (doc.version !== 1) throw new Error(`unsupported settings version ${JSON.stringify(doc.version)}`)
  if (!REPO.test(doc.repository ?? '')) throw new Error(`bad repository ${JSON.stringify(doc.repository)}`)
  assertMapping(doc.apps, 'apps')
  for (const [name, id] of Object.entries(doc.apps)) {
    if (name === ANY_SOURCE || !Number.isInteger(id)) throw new Error(`apps.${name} must be an app id (an integer)`)
  }
  for (const section of SECTIONS) {
    if (!Object.hasOwn(doc, section)) throw new Error(`the settings file has no "${section}:" section`)
  }
  assertMapping(doc.rulesets, 'rulesets')
  const ids = new Set()
  for (const [label, rs] of Object.entries(doc.rulesets)) {
    assertMapping(rs, `rulesets.${label}`)
    if (!Number.isInteger(rs.id)) throw new Error(`rulesets.${label}.id must be the ruleset id`)
    if (ids.has(rs.id)) throw new Error(`rulesets.${label}: ruleset id ${rs.id} is listed twice`)
    ids.add(rs.id)
    const checks = rs.rules?.required_status_checks?.required_status_checks
    if (checks !== undefined) assertSources(checks, doc.apps, `rulesets.${label}.rules.required_status_checks.required_status_checks`)
  }
  for (const section of ['branch_protection', 'merge_queue', 'environments']) assertMapping(doc[section], section)
  for (const [branch, bp] of Object.entries(doc.branch_protection)) {
    if (bp === NONE) continue
    assertMapping(bp, `branch_protection.${branch}`)
    const checks = bp.required_status_checks?.checks
    if (checks !== undefined) assertSources(checks, doc.apps, `branch_protection.${branch}.required_status_checks.checks`)
  }
  return doc
}

/** Read and validate an expected-settings file (default: the repo's own). */
export function loadExpected(file = SETTINGS_FILE) {
  return validateExpected(parseContractYaml(readFileSync(file, 'utf8'), { scalar: parseSettingsScalar }))
}

// ---------------------------------------------------------------------------
// Reading GitHub

/** Run `gh` with `args`; never throws on a non-zero exit. */
export function spawnGh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`could not start gh: ${r.error.message}`)
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

/** The JSON `message` of a failed `gh api` call, or null. */
function errorMessage(stdout) {
  try {
    return JSON.parse(stdout).message ?? null
  } catch {
    return null
  }
}

/**
 * Read-only GitHub calls through an injectable `run` (tests pass a fake gh).
 * `get(path, { absent })` returns null when GitHub answers 404 with exactly
 * the `absent` message – "Branch not protected" is a state, while any other
 * failure (a missing right, a typo) must stop the check, not read as "off".
 */
export function createReader(repo, run = spawnGh) {
  if (!REPO.test(repo ?? '')) throw new Error(`bad repository name ${JSON.stringify(repo)}`)
  const call = (args, absent) => {
    const r = run(args)
    if (r.status === 0) return r.stdout
    if (absent && /HTTP 404/.test(r.stderr) && errorMessage(r.stdout) === absent) return null
    throw new Error(`gh ${args.join(' ')} failed: ${r.stderr.trim() || `exit ${r.status}`}`)
  }
  const [owner, name] = repo.split('/')
  return {
    repo,
    get(path, { absent } = {}) {
      const out = call(['api', `repos/${repo}/${path}`], absent)
      return out === null ? null : JSON.parse(out)
    },
    /** Every item of a paginated list endpoint. */
    list(path) {
      return call(['api', '--paginate', `repos/${repo}/${path}`, '--jq', '.[] | @json'])
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l))
    },
    /** A GraphQL query with `owner` and `name` set to the repository. */
    graphql(query, vars = {}) {
      const args = ['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`]
      for (const [k, v] of Object.entries(vars)) args.push('-f', `${k}=${v}`)
      return JSON.parse(call(args)).data
    },
  }
}

// ---------------------------------------------------------------------------
// Normalising live settings into the file's shape

/** `{ <source name>: [check names] }` from GitHub's `{ context, <idKey> }` list. */
export function checksBySource(list, idKey, apps) {
  const names = new Map(Object.entries(apps).map(([n, id]) => [id, n]))
  const out = {}
  for (const c of list ?? []) {
    const id = c[idKey]
    const source = id === null || id === undefined ? ANY_SOURCE : (names.get(id) ?? `app-${id}`)
    ;(out[source] ??= []).push(c.context)
  }
  return out
}

/** Drop GitHub's link and id fields, which change without meaning anything. */
function stripNoise(value) {
  if (Array.isArray(value)) return value.map(stripNoise)
  if (!isMapping(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => !/(?:^|_)url$/.test(k) && k !== 'node_id')
      .map(([k, v]) => [k, stripNoise(v)]),
  )
}

function normaliseRules(rules, apps) {
  const out = {}
  for (const rule of rules ?? []) {
    let key = rule.type
    for (let n = 2; Object.hasOwn(out, key); n++) key = `${rule.type}#${n}`
    const params = stripNoise(rule.parameters ?? {})
    if (rule.type === 'required_status_checks') {
      params.required_status_checks = checksBySource(params.required_status_checks, 'integration_id', apps)
    }
    out[key] = params
  }
  return out
}

export function normaliseRuleset(rs, apps) {
  const { ref_name: refName, ...otherConditions } = rs.conditions ?? {}
  const out = {
    id: rs.id,
    name: rs.name,
    target: rs.target,
    enforcement: rs.enforcement,
    include: refName?.include ?? [],
    exclude: refName?.exclude ?? [],
    bypass_actors: (rs.bypass_actors ?? []).map((b) => `${b.actor_type}:${b.actor_id ?? ''}:${b.bypass_mode}`),
    rules: normaliseRules(rs.rules, apps),
  }
  if (Object.keys(otherConditions).length) out.other_conditions = stripNoise(otherConditions)
  return out
}

function readRulesets(gh, expected) {
  const labels = new Map(Object.entries(expected.rulesets).map(([label, rs]) => [rs.id, label]))
  const out = {}
  for (const { id } of gh.list('rulesets?includes_parents=true&per_page=100')) {
    out[labels.get(id) ?? `id-${id}`] = normaliseRuleset(gh.get(`rulesets/${id}`), expected.apps)
  }
  return out
}

/** Classic protection in the file's shape: `{ enabled: x }` fields become `x`. */
export function normaliseProtection(bp, apps) {
  if (bp === null) return NONE
  const out = {}
  for (const [key, value] of Object.entries(stripNoise(bp))) {
    if (key === 'required_status_checks') {
      out[key] = { strict: value.strict, checks: checksBySource(value.checks, 'app_id', apps) }
    } else if (key === 'restrictions') {
      out[key] = {
        users: (value.users ?? []).map((u) => u.login),
        teams: (value.teams ?? []).map((t) => t.slug),
        apps: (value.apps ?? []).map((a) => a.slug),
      }
    } else if (isMapping(value) && Object.keys(value).length === 1 && typeof value.enabled === 'boolean') {
      out[key] = value.enabled
    } else {
      out[key] = value
    }
  }
  return out
}

function readBranchProtection(gh, expected) {
  const out = {}
  for (const branch of Object.keys(expected.branch_protection)) {
    const bp = gh.get(`branches/${encodeURIComponent(branch)}/protection`, { absent: 'Branch not protected' })
    out[branch] = normaliseProtection(bp, expected.apps)
  }
  return out
}

const MERGE_QUEUE_QUERY =
  'query($owner:String!,$name:String!,$branch:String!){repository(owner:$owner,name:$name){mergeQueue(branch:$branch){configuration{' +
  'checkResponseTimeout maximumEntriesToBuild maximumEntriesToMerge minimumEntriesToMerge minimumEntriesToMergeWaitTime mergeMethod mergingStrategy}}}}'

function readMergeQueues(gh, expected) {
  const out = {}
  for (const branch of Object.keys(expected.merge_queue)) {
    const data = gh.graphql(MERGE_QUEUE_QUERY, { branch })
    out[branch] = data?.repository?.mergeQueue?.configuration ?? NONE
  }
  return out
}

function normaliseProtectionRule(rule) {
  if (rule.type === 'required_reviewers') {
    return {
      reviewers: (rule.reviewers ?? []).map((r) => `${r.type}:${r.reviewer?.login ?? r.reviewer?.slug}`),
      prevent_self_review: rule.prevent_self_review,
    }
  }
  // The rule's own id and type say nothing about the setting.
  return Object.fromEntries(Object.entries(stripNoise(rule)).filter(([k]) => k !== 'id' && k !== 'type'))
}

export function normaliseEnvironment(env, branchPolicies) {
  const out = {
    can_admins_bypass: env.can_admins_bypass,
    deployment_branch_policy: env.deployment_branch_policy ?? NONE,
  }
  if (branchPolicies !== null) out.branch_policies = branchPolicies.map((p) => `${p.type ?? 'branch'}:${p.name}`)
  out.protection_rules = Object.fromEntries((env.protection_rules ?? []).map((r) => [r.type, normaliseProtectionRule(r)]))
  return out
}

function readEnvironments(gh) {
  const res = gh.get('environments?per_page=100')
  const envs = res.environments ?? []
  if ((res.total_count ?? envs.length) > envs.length) throw new Error(`more than ${envs.length} environments – add paging`)
  const out = {}
  for (const env of envs) {
    const name = encodeURIComponent(env.name)
    const policies = env.deployment_branch_policy?.custom_branch_policies
      ? (gh.get(`environments/${name}/deployment-branch-policies?per_page=100`).branch_policies ?? [])
      : null
    out[env.name] = normaliseEnvironment(env, policies)
  }
  return out
}

function readActions(gh) {
  const perms = gh.get('actions/permissions')
  const out = { ...perms, ...gh.get('actions/permissions/workflow') }
  if (perms.allowed_actions === 'selected') out.selected_actions = stripNoise(gh.get('actions/permissions/selected-actions'))
  out.fork_pr_contributor_approval = gh.get('actions/permissions/fork-pr-contributor-approval').approval_policy
  return stripNoise(out)
}

/** Read every compared section from GitHub, in the file's shape. */
export function readLive(gh, expected) {
  return {
    rulesets: readRulesets(gh, expected),
    branch_protection: readBranchProtection(gh, expected),
    merge_queue: readMergeQueues(gh, expected),
    environments: readEnvironments(gh),
    actions: readActions(gh),
    immutable_releases: gh.get('immutable-releases'),
  }
}

// ---------------------------------------------------------------------------
// Comparing

const show = (v) => JSON.stringify(v)

/**
 * Flatten to `path -> shown value`. A list of plain values is compared as a
 * set (sorted); an empty mapping or list is a leaf, so "present, empty"
 * still counts.
 */
export function flatten(value, path = '', out = new Map()) {
  if (Array.isArray(value)) {
    const plain = value.every((v) => v === null || typeof v !== 'object')
    out.set(path, plain ? `[${value.map(show).sort().join(', ')}]` : show(value))
  } else if (isMapping(value)) {
    const keys = Object.keys(value)
    if (keys.length === 0) out.set(path, '{}')
    for (const k of keys) flatten(value[k], path ? `${path}.${k}` : k, out)
  } else {
    out.set(path, show(value ?? null))
  }
  return out
}

/** The nearest path in `map` that is `path` or a parent of it. */
function leafAbove(map, path) {
  for (let p = path; p; p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : '') {
    if (map.has(p)) return p
  }
  return null
}

/**
 * Every difference between the expected and live settings, sorted by path.
 * Where one side has a single value and the other a whole block (for
 * example `none` against a protection), it is reported once, at that path.
 * @returns {{ path: string, kind: 'changed'|'missing'|'unexpected', expected?: string, live?: string }[]}
 */
export function diffSettings(expected, live) {
  const out = new Map()
  // A whole ruleset, environment or branch entry on one side only is one line.
  const pick = (doc, other, kind) =>
    Object.fromEntries(
      SECTIONS.map((s) => {
        const mine = isMapping(doc[s]) ? doc[s] : {}
        const theirs = isMapping(other[s]) ? other[s] : {}
        const shared = Object.entries(mine).filter(([k, v]) => {
          if (Object.hasOwn(theirs, k)) return true
          const shown = isMapping(v) ? '(a block of settings)' : show(v)
          out.set(`${s}.${k}`, { path: `${s}.${k}`, kind, [kind === 'missing' ? 'expected' : 'live']: shown })
          return false
        })
        return [s, isMapping(doc[s]) ? Object.fromEntries(shared) : doc[s]]
      }),
    )
  const want = flatten(pick(expected, live, 'missing'))
  const got = flatten(pick(live, expected, 'unexpected'))
  for (const [path, value] of want) {
    if (got.has(path)) {
      if (got.get(path) !== value) out.set(path, { path, kind: 'changed', expected: value, live: got.get(path) })
      continue
    }
    const above = leafAbove(got, path)
    if (above) out.set(above, { path: above, kind: 'changed', expected: '(a block of settings)', live: got.get(above) })
    else out.set(path, { path, kind: 'missing', expected: value })
  }
  for (const [path, value] of got) {
    if (want.has(path) || out.has(path)) continue
    const above = leafAbove(want, path)
    if (above) out.set(above, { path: above, kind: 'changed', expected: want.get(above), live: '(a block of settings)' })
    else out.set(path, { path, kind: 'unexpected', live: value })
  }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path))
}

export function formatDifference(d) {
  if (d.kind === 'missing') return `missing     ${d.path}: expected ${d.expected}, GitHub has nothing`
  if (d.kind === 'unexpected') return `unexpected  ${d.path}: GitHub has ${d.live}, the file has nothing`
  return `changed     ${d.path}: expected ${d.expected}, GitHub has ${d.live}`
}

/** Run the check; returns the exit code. `log` receives each output line. */
export function run({ file = SETTINGS_FILE, gh: runGh = spawnGh, log = console.log } = {}) {
  const expected = loadExpected(file)
  const live = readLive(createReader(expected.repository, runGh), expected)
  const diffs = diffSettings(expected, live)
  for (const d of diffs) log(formatDifference(d))
  log(
    diffs.length
      ? `Settings drift: ${diffs.length} difference(s) between ${expected.repository} and the expected settings.`
      : `Settings drift: none – ${expected.repository} matches the expected settings.`,
  )
  return diffs.length ? 1 : 0
}

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) opts.file = argv[++i]
    else throw new Error(`unknown argument ${JSON.stringify(argv[i])} – usage: settings-drift.mjs [--file <path>]`)
  }
  return opts
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = run(parseArgs(process.argv.slice(2)))
  } catch (err) {
    console.error(`::error::Settings drift check could not run: ${err.message}`)
    process.exitCode = 2
  }
}
