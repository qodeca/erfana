// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Raw-results bundles: the untrusted half of the trust zones (operating model
 * v4, section 7 principle 2, appendix A1, findings F2 and G3).
 *
 * A job that runs PR code (zone U) has no secrets and decides nothing: it only
 * records what ran, as one bundle per shard, and uploads it. A later trusted
 * verdict job (zone T, M1 item 9) downloads the bundles, checks them with
 * develop's copy of this file and recomputes everything; a missing or broken
 * bundle counts as FAIL. The format is fixed and documented in
 * docs/testing/proof-raw-results.md; its JSON Schema is
 * scripts/proof/raw-results.schema.json.
 *
 * A bundle is one directory holding exactly:
 *   manifest.json – what ran (suite, runner, shard), where (the GitHub run, as
 *                   the job saw it), the job's own claim about the outcome, and
 *                   the SHA-256 and size of every file it describes;
 *   results.json  – the runner's own JSON report, unchanged (absent when the
 *                   run wrote none – the manifest then says `results: null`).
 *
 *   node scripts/proof/raw-results.mjs build --suite <s> --shard <i/n> --out <dir>
 *        [--results <file>] [--input <file>]... [--outcome <o>]
 *   node scripts/proof/raw-results.mjs validate <root> [--suite <s> --shards <n> [--sha <sha>]]
 *
 * `build` never fails on what the tests did – a missing or unreadable report is
 * recorded, not hidden – and exits 2 only when it cannot write the bundle.
 * `validate` reads every bundle directory directly under <root>; with --suite
 * and --shards it also checks that the set is complete. Exit 0 = valid; 1 =
 * findings, listed; 2 = could not run.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { COUNTERS, COUNT_KEYS } from './raw-results-counts.mjs'

export const FORMAT = 'erfana-proof-raw/1'
export const MANIFEST_NAME = 'manifest.json'
export const RESULTS_NAME = 'results.json'
/** Every suite a bundle may name, and the runner whose report it carries. */
export const SUITES = { 'e2e-linux': 'playwright', unit: 'vitest' }
/** The job's own claim about its test step (a GitHub step outcome, or `unknown`). */
export const OUTCOMES = ['success', 'failure', 'cancelled', 'skipped', 'unknown']
export const MANIFEST_KEYS = ['format', 'suite', 'runner', 'shard', 'source', 'outcome', 'createdAt', 'results', 'inputs']
export const SOURCE_KEYS = ['repository', 'event', 'ref', 'sha', 'headSha', 'baseSha', 'prNumber', 'runId', 'runAttempt', 'workflowRef', 'job']
export const LIMITS = { manifestBytes: 64 * 1024, resultsBytes: 64 * 1024 * 1024, inputs: 32, shards: 64 }

const SHA1 = /^[0-9a-f]{40}$/
const SHA256 = /^[0-9a-f]{64}$/
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const DIGITS = /^[1-9][0-9]{0,19}$/
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isCount = (v) => Number.isSafeInteger(v) && v >= 0

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** `i/n` → `{ index, total }`, or null when it is not a valid shard. */
export function parseShard(text) {
  const m = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(String(text ?? ''))
  if (!m) return null
  const shard = { index: Number(m[1]), total: Number(m[2]) }
  return shard.index <= shard.total && shard.total <= LIMITS.shards ? shard : null
}

/** The bundle directory name for one shard of a suite: `<suite>-shard-<i>`. */
export const bundleName = (suite, index) => `${suite}-shard-${index}`

/**
 * The GitHub run as this job sees it, from the default environment variables
 * and the event payload. A claim only: the verdict job takes the run's facts
 * from the GitHub API and compares them with this.
 */
export function sourceFromEnv(env = process.env) {
  let event = {}
  try {
    if (env.GITHUB_EVENT_PATH) event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
  } catch {
    event = {}
  }
  const pr = isObject(event.pull_request) ? event.pull_request : null
  const group = isObject(event.merge_group) ? event.merge_group : null
  const str = (v) => (typeof v === 'string' && v !== '' ? v : null)
  return {
    repository: str(env.GITHUB_REPOSITORY),
    event: str(env.GITHUB_EVENT_NAME),
    ref: str(env.GITHUB_REF),
    sha: str(env.GITHUB_SHA),
    headSha: str(pr?.head?.sha) ?? str(group?.head_sha),
    baseSha: str(pr?.base?.sha) ?? str(group?.base_sha),
    prNumber: Number.isSafeInteger(pr?.number) ? pr.number : null,
    runId: str(env.GITHUB_RUN_ID),
    runAttempt: str(env.GITHUB_RUN_ATTEMPT),
    workflowRef: str(env.GITHUB_WORKFLOW_REF),
    job: str(env.GITHUB_JOB),
  }
}

/** Counts for a report's bytes, or `{ counts: null, error }` when they cannot be read. */
export function readCounts(runner, bytes) {
  try {
    return { counts: COUNTERS[runner](JSON.parse(bytes.toString('utf8'))), error: null }
  } catch (err) {
    return { counts: null, error: err.message }
  }
}

/**
 * Write one bundle. Never judges the tests: a missing report gives
 * `results: null`, an unreadable one is kept with `counts: null`.
 * @returns {{ manifest: object, warnings: string[] }}
 */
export function buildBundle({ outDir, suite, shard, resultsFile = null, inputs = [], outcome = 'unknown', source, now = new Date() }) {
  const runner = SUITES[suite]
  if (!runner) throw new Error(`unknown suite ${JSON.stringify(suite)}; expected one of ${Object.keys(SUITES).join(', ')}`)
  const parsed = parseShard(shard)
  if (!parsed) throw new Error(`--shard must be i/n with 1 ≤ i ≤ n ≤ ${LIMITS.shards}, got ${JSON.stringify(shard)}`)
  if (!OUTCOMES.includes(outcome)) throw new Error(`--outcome must be one of ${OUTCOMES.join(', ')}, got ${JSON.stringify(outcome)}`)
  if (inputs.length > LIMITS.inputs) throw new Error(`at most ${LIMITS.inputs} --input files, got ${inputs.length}`)
  const warnings = []
  mkdirSync(outDir, { recursive: true })
  if (readdirSync(outDir).length > 0) throw new Error(`${outDir} is not empty`)

  let results = null
  if (resultsFile && existsSync(resultsFile)) {
    const bytes = readFileSync(resultsFile)
    const { counts, error } = readCounts(runner, bytes)
    if (error) warnings.push(`the ${runner} report cannot be counted: ${error}`)
    copyFileSync(resultsFile, path.join(outDir, RESULTS_NAME))
    results = { file: RESULTS_NAME, sha256: sha256(bytes), bytes: bytes.length, counts }
  } else {
    warnings.push(`no ${runner} report${resultsFile ? ` at ${resultsFile}` : ''}; recorded as results: null`)
  }

  const hashed = inputs.map((file) => {
    const name = path.basename(file)
    if (!SAFE_NAME.test(name)) throw new Error(`input file name ${JSON.stringify(name)} is not a plain name`)
    const bytes = readFileSync(file)
    return { name, sha256: sha256(bytes), bytes: bytes.length }
  })

  const manifest = {
    format: FORMAT,
    suite,
    runner,
    shard: parsed,
    source,
    outcome,
    createdAt: now.toISOString(),
    results,
    inputs: hashed,
  }
  writeFileSync(path.join(outDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`)
  return { manifest, warnings }
}

function checkKeys(value, allowed, where, findings) {
  for (const k of Object.keys(value)) if (!allowed.includes(k)) findings.push(`${where} has an unknown key ${JSON.stringify(k)}`)
  for (const k of allowed) if (!Object.hasOwn(value, k)) findings.push(`${where} lacks ${JSON.stringify(k)}`)
}

function checkSource(source, findings) {
  if (!isObject(source)) return findings.push('source is not an object')
  checkKeys(source, SOURCE_KEYS, 'source', findings)
  const nullable = (k, test) => {
    const v = source[k]
    if (v !== null && v !== undefined && !test(v)) findings.push(`source.${k} is malformed: ${JSON.stringify(v).slice(0, 80)}`)
  }
  const shortString = (v) => typeof v === 'string' && v.length > 0 && v.length <= 256 && ![...v].some((c) => c.charCodeAt(0) < 0x20)
  for (const k of ['sha', 'headSha', 'baseSha']) nullable(k, (v) => typeof v === 'string' && SHA1.test(v))
  for (const k of ['runId', 'runAttempt']) nullable(k, (v) => typeof v === 'string' && DIGITS.test(v))
  nullable('prNumber', (v) => Number.isSafeInteger(v) && v > 0)
  nullable('repository', (v) => typeof v === 'string' && /^[\w.-]+\/[\w.-]+$/.test(v))
  for (const k of ['event', 'ref', 'workflowRef', 'job']) nullable(k, shortString)
}

/** Check a manifest's shape only (no files). Returns findings. */
export function checkManifest(m) {
  const findings = []
  if (!isObject(m)) return ['manifest is not a JSON object']
  checkKeys(m, MANIFEST_KEYS, 'manifest', findings)
  if (m.format !== FORMAT) findings.push(`format is ${JSON.stringify(m.format)}, expected ${FORMAT}`)
  if (!Object.hasOwn(SUITES, m.suite)) findings.push(`suite ${JSON.stringify(m.suite)} is not known`)
  else if (m.runner !== SUITES[m.suite]) findings.push(`runner ${JSON.stringify(m.runner)} does not match suite ${m.suite}`)
  const s = m.shard
  if (!isObject(s) || !parseShard(`${s.index}/${s.total}`) || Object.keys(s).length !== 2) findings.push('shard must be { index, total } with 1 ≤ index ≤ total')
  checkSource(m.source, findings)
  if (!OUTCOMES.includes(m.outcome)) findings.push(`outcome ${JSON.stringify(m.outcome)} is not one of ${OUTCOMES.join(', ')}`)
  if (typeof m.createdAt !== 'string' || !ISO_TIME.test(m.createdAt)) findings.push('createdAt is not an ISO 8601 UTC time')
  if (!Array.isArray(m.inputs) || m.inputs.length > LIMITS.inputs) findings.push(`inputs must be a list of at most ${LIMITS.inputs}`)
  else {
    m.inputs.forEach((f, i) => {
      if (!isObject(f) || !SAFE_NAME.test(f.name) || !SHA256.test(f.sha256) || !isCount(f.bytes) || Object.keys(f).length !== 3) {
        findings.push(`inputs[${i}] must be { name, sha256, bytes } with a plain name`)
      }
    })
  }
  const r = m.results
  if (r !== null && r !== undefined) {
    if (!isObject(r)) findings.push('results must be an object or null')
    else {
      checkKeys(r, ['file', 'sha256', 'bytes', 'counts'], 'results', findings)
      if (r.file !== RESULTS_NAME) findings.push(`results.file must be ${RESULTS_NAME}`)
      if (!SHA256.test(r.sha256)) findings.push('results.sha256 is not a SHA-256')
      if (!isCount(r.bytes)) findings.push('results.bytes is not a size')
      if (r.counts !== null && (!isObject(r.counts) || COUNT_KEYS.some((k) => !isCount(r.counts[k])) || Object.keys(r.counts).length !== COUNT_KEYS.length)) {
        findings.push(`results.counts must be null or { ${COUNT_KEYS.join(', ')} }`)
      }
    }
  }
  return findings
}

/** A regular file inside `dir` (never a link), read whole, or a finding. */
function readPlainFile(dir, name, maxBytes) {
  const file = path.join(dir, name)
  const st = lstatSync(file, { throwIfNoEntry: false })
  if (!st) return { finding: `${name} is missing` }
  if (!st.isFile()) return { finding: `${name} is not a regular file` }
  if (st.size > maxBytes) return { finding: `${name} is ${st.size} bytes, over the ${maxBytes}-byte limit` }
  return { bytes: readFileSync(file) }
}

/**
 * Check one bundle directory as possibly hostile: its manifest, that it holds
 * exactly the files the manifest lists, their hashes and sizes, and the counts
 * recomputed from the report.
 * @returns {{ manifest: object|null, findings: string[] }}
 */
export function validateBundle(dir) {
  const findings = []
  const st = lstatSync(dir, { throwIfNoEntry: false })
  if (!st || !st.isDirectory()) return { manifest: null, findings: [`${dir} is not a directory`] }
  const raw = readPlainFile(dir, MANIFEST_NAME, LIMITS.manifestBytes)
  if (raw.finding) return { manifest: null, findings: [raw.finding] }
  let manifest
  try {
    manifest = JSON.parse(raw.bytes.toString('utf8'))
  } catch (err) {
    return { manifest: null, findings: [`${MANIFEST_NAME} is not JSON: ${err.message}`] }
  }
  findings.push(...checkManifest(manifest))
  if (findings.length) return { manifest: null, findings }

  const expected = new Set([MANIFEST_NAME, ...(manifest.results ? [RESULTS_NAME] : [])])
  for (const name of readdirSync(dir)) if (!expected.has(name)) findings.push(`unexpected entry ${JSON.stringify(name)} in the bundle`)
  if (manifest.results) {
    const r = manifest.results
    const res = readPlainFile(dir, RESULTS_NAME, LIMITS.resultsBytes)
    if (res.finding) findings.push(res.finding)
    else if (res.bytes.length !== r.bytes || sha256(res.bytes) !== r.sha256) findings.push(`${RESULTS_NAME} does not match its size or SHA-256 in the manifest`)
    else {
      const { counts, error } = readCounts(manifest.runner, res.bytes)
      if (error) findings.push(`${RESULTS_NAME} cannot be counted: ${error}`)
      else if (r.counts === null) findings.push(`results.counts is null but ${RESULTS_NAME} can be counted`)
      else {
        const differ = COUNT_KEYS.filter((k) => counts[k] !== r.counts[k])
        if (differ.length) findings.push(`results.counts disagree with ${RESULTS_NAME} on ${differ.map((k) => `${k} (${r.counts[k]} vs ${counts[k]})`).join(', ')}`)
      }
    }
  }
  return { manifest: findings.length ? null : manifest, findings }
}

/**
 * Is the set of bundles for one suite complete? `expected` comes from the
 * trusted side (develop's workflow), never from a manifest: a PR could claim
 * `total: 1`. Every shard 1..shards must appear exactly once, with results,
 * from one commit. A missing or empty shard is a finding: the verdict reads it
 * as FAIL.
 * @param bundles valid manifests
 */
export function checkSet(bundles, { suite, shards, sha = null }) {
  const findings = []
  const mine = bundles.filter((m) => m.suite === suite)
  const seen = new Map()
  for (const m of mine) {
    if (m.shard.total !== shards) findings.push(`${suite} shard ${m.shard.index} says ${m.shard.total} shards, expected ${shards}`)
    seen.set(m.shard.index, (seen.get(m.shard.index) ?? 0) + 1)
    if (!m.results) findings.push(`${suite} shard ${m.shard.index}/${shards} recorded no results`)
    else if (!m.results.counts) findings.push(`${suite} shard ${m.shard.index}/${shards} has results that cannot be counted`)
  }
  for (let i = 1; i <= shards; i++) {
    const n = seen.get(i) ?? 0
    if (n === 0) findings.push(`${suite} shard ${i}/${shards} is missing`)
    if (n > 1) findings.push(`${suite} shard ${i}/${shards} appears ${n} times`)
  }
  const shas = new Set(mine.map((m) => m.source.sha))
  if (shas.size > 1) findings.push(`${suite} bundles come from ${shas.size} different commits`)
  if (sha && mine.some((m) => m.source.sha !== sha)) findings.push(`${suite} bundles are not all from ${sha}`)
  return findings
}

/** Sum of the counts of manifests that have them. */
export function totals(bundles) {
  const sum = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]))
  for (const m of bundles) for (const k of COUNT_KEYS) sum[k] += m.results?.counts?.[k] ?? 0
  return sum
}

/** Every bundle directly under `root`: valid manifests and findings. */
export function validateRoot(root) {
  const manifests = []
  const findings = []
  const st = lstatSync(root, { throwIfNoEntry: false })
  if (!st || !st.isDirectory()) throw new Error(`${root} is not a directory`)
  for (const name of readdirSync(root).sort()) {
    const { manifest, findings: f } = validateBundle(path.join(root, name))
    findings.push(...f.map((x) => `${name}: ${x}`))
    if (manifest) {
      if (name !== bundleName(manifest.suite, manifest.shard.index)) findings.push(`${name}: the directory should be named ${bundleName(manifest.suite, manifest.shard.index)}`)
      manifests.push(manifest)
    }
  }
  return { manifests, findings }
}

/** Parse `--key value` pairs; `--input` may repeat. */
export function parseArgs(argv) {
  const opts = { positional: [], input: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) {
      opts.positional.push(a)
      continue
    }
    const key = a.slice(2)
    const value = argv[++i]
    if (value === undefined) throw new Error(`${a} needs a value`)
    if (key === 'input') opts.input.push(value)
    else opts[key] = value
  }
  return opts
}

const USAGE =
  'usage: node scripts/proof/raw-results.mjs build --suite <s> --shard <i/n> --out <dir> [--results <file>] [--input <file>]... [--outcome <o>]\n' +
  '       node scripts/proof/raw-results.mjs validate <root> [--suite <s> --shards <n> [--sha <sha>]]'

/** Run a command; returns the exit code. */
export function run(argv, { env = process.env, log = console.log } = {}) {
  const [command, ...rest] = argv
  const opts = parseArgs(rest)
  if (command === 'build') {
    if (!opts.suite || !opts.shard || !opts.out) throw new Error(USAGE)
    const { manifest, warnings } = buildBundle({
      outDir: opts.out,
      suite: opts.suite,
      shard: opts.shard,
      resultsFile: opts.results ?? null,
      inputs: opts.input,
      outcome: opts.outcome ?? 'unknown',
      source: sourceFromEnv(env),
    })
    for (const w of warnings) log(`::warning::${w}`)
    const c = manifest.results?.counts
    log(`Raw results for ${manifest.suite} shard ${opts.shard}: ${c ? COUNT_KEYS.map((k) => `${k} ${c[k]}`).join(', ') : 'no counts'} → ${opts.out}`)
    return 0
  }
  if (command === 'validate') {
    const root = opts.positional[0]
    if (!root || (opts.suite && !opts.shards)) throw new Error(USAGE)
    const { manifests, findings } = validateRoot(root)
    if (opts.suite) {
      const shards = Number(opts.shards)
      if (!Number.isSafeInteger(shards) || shards < 1 || shards > LIMITS.shards) throw new Error(`--shards must be 1–${LIMITS.shards}`)
      findings.push(...checkSet(manifests, { suite: opts.suite, shards, sha: opts.sha ?? null }))
    }
    const t = totals(manifests)
    log(`${manifests.length} valid bundle(s): ${COUNT_KEYS.map((k) => `${k} ${t[k]}`).join(', ')}.`)
    for (const f of findings) log(`::error::${f}`)
    return findings.length ? 1 : 0
  }
  throw new Error(USAGE)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = run(process.argv.slice(2))
  } catch (err) {
    console.error(`::error::raw-results could not run: ${err.message}`)
    process.exitCode = 2
  }
}
