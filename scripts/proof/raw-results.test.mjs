// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COUNT_KEYS, countPlaywright, countVitest } from './raw-results-counts.mjs'
import {
  FORMAT,
  LIMITS,
  MANIFEST_KEYS,
  MANIFEST_NAME,
  OUTCOMES,
  RESULTS_NAME,
  SOURCE_KEYS,
  SUITES,
  buildBundle,
  bundleName,
  checkManifest,
  checkSet,
  parseArgs,
  parseShard,
  run,
  sha256,
  sourceFromEnv,
  totals,
  validateBundle,
  validateRoot,
} from './raw-results.mjs'

const SCRIPT = fileURLToPath(new URL('./raw-results.mjs', import.meta.url))
const SCHEMA = JSON.parse(readFileSync(fileURLToPath(new URL('./raw-results.schema.json', import.meta.url)), 'utf8'))
const SHA = 'a'.repeat(40)
const OTHER_SHA = 'b'.repeat(40)

/** A Playwright JSON report with one test per status given. */
function playwrightReport(statuses, { errors = [] } = {}) {
  const stats = { startTime: '2026-12-15T00:00:00.000Z', duration: 1, expected: 0, unexpected: 0, flaky: 0, skipped: 0 }
  for (const s of statuses) stats[s]++
  const tests = statuses.map((status) => ({ status, projectName: 'electron', results: [] }))
  return {
    config: {},
    suites: [{ title: 'a.e2e.ts', file: 'a.e2e.ts', specs: [], suites: [{ title: 'group', specs: [{ title: 't', tests }] }] }],
    errors,
    stats,
  }
}

/** A Vitest JSON report: one file per entry, each a list of statuses. */
function vitestReport(files) {
  const testResults = files.map(({ statuses, status }) => ({
    name: '/x.test.ts',
    status: status ?? (statuses.includes('failed') ? 'failed' : 'passed'),
    assertionResults: statuses.map((s) => ({ status: s, title: 't' })),
  }))
  const all = files.flatMap((f) => f.statuses)
  return {
    numTotalTests: all.length,
    numPassedTests: all.filter((s) => s === 'passed').length,
    numFailedTests: all.filter((s) => s === 'failed').length,
    testResults,
  }
}

const source = (sha = SHA) => Object.fromEntries(SOURCE_KEYS.map((k) => [k, k === 'sha' ? sha : null]))

let work
beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'raw-results-'))
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

let seq = 0
/** Write `report` to a file and build a bundle for it under work/<root> (a fresh root unless named). */
function bundle(report, { suite = 'e2e-linux', shard = '1/1', sha = SHA, inputs = [], root = `root-${++seq}` } = {}) {
  const parsed = parseShard(shard)
  const resultsFile = path.join(work, `in-${++seq}.json`)
  if (report !== undefined) writeFileSync(resultsFile, typeof report === 'string' ? report : JSON.stringify(report))
  const outDir = path.join(work, root, bundleName(suite, parsed.index))
  return { outDir, ...buildBundle({ outDir, suite, shard, resultsFile, inputs, source: source(sha), now: new Date(0) }) }
}

describe('countPlaywright', () => {
  it('counts every status across nested suites and checks the stats', () => {
    const report = playwrightReport(['expected', 'expected', 'unexpected', 'flaky', 'skipped'], { errors: [{ message: 'x' }] })
    expect(countPlaywright(report)).toEqual({ total: 5, passed: 2, failed: 1, flaky: 1, skipped: 1, errors: 1 })
  })

  it('counts an empty run as zero', () => {
    expect(countPlaywright(playwrightReport([]))).toEqual(Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])))
  })

  it('rejects stats edited to hide a failure', () => {
    const report = playwrightReport(['expected', 'unexpected'])
    report.stats.unexpected = 0
    report.stats.expected = 2
    expect(() => countPlaywright(report)).toThrow(/stats\.expected is 2 but the report lists 1/)
  })

  it('rejects an unknown status, a spec with no tests and something that is not a report', () => {
    expect(() => countPlaywright(playwrightReport(['passed']))).toThrow(/unknown Playwright test status "passed"/)
    const noTests = playwrightReport([])
    noTests.suites[0].specs.push({ title: 'x' })
    expect(() => countPlaywright(noTests)).toThrow(/no tests list/)
    for (const bad of [null, [], {}, { suites: [], errors: [] }]) expect(() => countPlaywright(bad)).toThrow(/not a Playwright JSON report/)
  })

  it('walks a deeply nested report without overflowing the stack', () => {
    const report = playwrightReport(['expected'])
    let suite = report.suites[0].suites[0]
    for (let i = 0; i < 100_000; i++) {
      const child = { title: `s${i}`, specs: [], suites: [] }
      suite.suites = [child]
      suite = child
    }
    suite.specs = [{ title: 'deep', tests: [{ status: 'expected', results: [] }] }]
    report.stats.expected = 2
    expect(countPlaywright(report)).toMatchObject({ total: 2, passed: 2 })
  })
})

describe('countVitest', () => {
  it('counts passed, failed and every kind of skipped', () => {
    const report = vitestReport([{ statuses: ['passed', 'failed', 'skipped', 'pending', 'todo'] }])
    expect(countVitest(report)).toEqual({ total: 5, passed: 1, failed: 1, flaky: 0, skipped: 3, errors: 0 })
  })

  it('counts a failed file with no failed test (one that did not load) as an error', () => {
    const report = vitestReport([{ statuses: [], status: 'failed' }, { statuses: ['passed'] }])
    expect(countVitest(report)).toMatchObject({ total: 1, passed: 1, errors: 1 })
  })

  it('rejects totals that disagree with the tests, and unknown statuses', () => {
    const report = vitestReport([{ statuses: ['passed', 'failed'] }])
    report.numFailedTests = 0
    expect(() => countVitest(report)).toThrow(/numFailedTests is 0 but the report lists 1/)
    expect(() => countVitest(vitestReport([{ statuses: ['ok'] }]))).toThrow(/unknown Vitest test status/)
    expect(() => countVitest({})).toThrow(/not a Vitest JSON report/)
  })
})

describe('parseShard and parseArgs', () => {
  it('accepts i/n within the limits and rejects the rest', () => {
    expect(parseShard('1/1')).toEqual({ index: 1, total: 1 })
    expect(parseShard('6/6')).toEqual({ index: 6, total: 6 })
    expect(parseShard(`1/${LIMITS.shards}`)).toEqual({ index: 1, total: LIMITS.shards })
    for (const bad of ['0/6', '7/6', `1/${LIMITS.shards + 1}`, '1/0', 'a/b', '1', '', null, ' 1/6', '01/6']) {
      expect(parseShard(bad)).toBeNull()
    }
  })

  it('reads repeated --input values and positionals, and refuses a flag with no value', () => {
    expect(parseArgs(['root', '--input', 'a', '--input', 'b', '--suite', 'unit'])).toEqual({ positional: ['root'], input: ['a', 'b'], suite: 'unit' })
    expect(() => parseArgs(['--suite'])).toThrow(/needs a value/)
  })
})

describe('sourceFromEnv', () => {
  it('reads a pull_request run, with head, base and number from the event', () => {
    const eventPath = path.join(work, 'event.json')
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 7, head: { sha: SHA }, base: { sha: OTHER_SHA } } }))
    const s = sourceFromEnv({ GITHUB_REPOSITORY: 'qodeca/erfana', GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: SHA, GITHUB_RUN_ID: '42', GITHUB_EVENT_PATH: eventPath })
    expect(s).toMatchObject({ repository: 'qodeca/erfana', event: 'pull_request', sha: SHA, headSha: SHA, baseSha: OTHER_SHA, prNumber: 7, runId: '42', job: null })
    expect(Object.keys(s)).toEqual(SOURCE_KEYS)
  })

  it('reads a merge group, and survives a missing or broken event file', () => {
    const eventPath = path.join(work, 'event.json')
    writeFileSync(eventPath, JSON.stringify({ merge_group: { head_sha: SHA, base_sha: OTHER_SHA } }))
    expect(sourceFromEnv({ GITHUB_EVENT_PATH: eventPath })).toMatchObject({ headSha: SHA, baseSha: OTHER_SHA, prNumber: null })
    writeFileSync(eventPath, '{not json')
    expect(sourceFromEnv({ GITHUB_EVENT_PATH: eventPath }).headSha).toBeNull()
    expect(sourceFromEnv({ GITHUB_EVENT_PATH: path.join(work, 'missing.json') }).headSha).toBeNull()
  })
})

describe('buildBundle', () => {
  it('writes the manifest and an unchanged copy of the report, with hashes and counts', () => {
    const report = playwrightReport(['expected', 'unexpected'])
    const blob = path.join(work, 'report-electron-1.zip')
    writeFileSync(blob, 'zip bytes')
    const { outDir, manifest, warnings } = bundle(report, { inputs: [blob] })
    expect(warnings).toEqual([])
    const copied = readFileSync(path.join(outDir, RESULTS_NAME))
    expect(copied.toString()).toBe(JSON.stringify(report))
    expect(manifest).toMatchObject({
      format: FORMAT,
      suite: 'e2e-linux',
      runner: 'playwright',
      shard: { index: 1, total: 1 },
      outcome: 'unknown',
      createdAt: '1970-01-01T00:00:00.000Z',
      results: { file: RESULTS_NAME, sha256: sha256(copied), bytes: copied.length, counts: { total: 2, passed: 1, failed: 1 } },
      inputs: [{ name: 'report-electron-1.zip', sha256: sha256(Buffer.from('zip bytes')), bytes: 9 }],
    })
    expect(JSON.parse(readFileSync(path.join(outDir, MANIFEST_NAME), 'utf8'))).toEqual(manifest)
    expect(checkManifest(manifest)).toEqual([])
  })

  it('records a missing report as results: null and an unreadable one with counts: null', () => {
    const missing = bundle(undefined)
    expect(missing.manifest.results).toBeNull()
    expect(missing.warnings[0]).toMatch(/no playwright report/)
    const broken = bundle('{oops', { shard: '1/2' })
    expect(broken.manifest.results).toMatchObject({ counts: null })
    expect(broken.warnings[0]).toMatch(/cannot be counted/)
  })

  it('refuses an unknown suite, a bad shard or outcome, a non-empty output, and an unsafe input name', () => {
    const outDir = path.join(work, 'out')
    const base = { outDir, suite: 'unit', shard: '1/4', source: source() }
    expect(() => buildBundle({ ...base, suite: 'nope' })).toThrow(/unknown suite/)
    expect(() => buildBundle({ ...base, shard: '5/4' })).toThrow(/--shard/)
    expect(() => buildBundle({ ...base, outcome: 'green' })).toThrow(/--outcome/)
    expect(() => buildBundle({ ...base, inputs: Array(LIMITS.inputs + 1).fill('x') })).toThrow(/at most/)
    const odd = path.join(work, '.hidden')
    writeFileSync(odd, 'x')
    expect(() => buildBundle({ ...base, inputs: [odd] })).toThrow(/not a plain name/)
    mkdirSync(outDir, { recursive: true })
    writeFileSync(path.join(outDir, 'left-over'), 'x')
    expect(() => buildBundle(base)).toThrow(/not empty/)
  })
})

describe('validateBundle', () => {
  it('accepts a bundle as built, with and without results', () => {
    expect(validateBundle(bundle(playwrightReport(['expected'])).outDir).findings).toEqual([])
    expect(validateBundle(bundle(undefined, { shard: '1/2' }).outDir).findings).toEqual([])
  })

  it('catches a report changed after the manifest was written', () => {
    const { outDir } = bundle(playwrightReport(['unexpected']))
    writeFileSync(path.join(outDir, RESULTS_NAME), JSON.stringify(playwrightReport(['expected'])))
    expect(validateBundle(outDir).findings).toEqual([`${RESULTS_NAME} does not match its size or SHA-256 in the manifest`])
  })

  it('catches counts edited in the manifest to hide a failure', () => {
    const { outDir, manifest } = bundle(playwrightReport(['unexpected']))
    manifest.results.counts = { ...manifest.results.counts, passed: 1, failed: 0 }
    writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest))
    expect(validateBundle(outDir).findings[0]).toMatch(/counts disagree .* on passed \(1 vs 0\), failed \(0 vs 1\)/)
  })

  it('catches counts nulled although the report can be read, and a report that cannot be counted', () => {
    const { outDir, manifest } = bundle(playwrightReport(['expected']))
    manifest.results.counts = null
    writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest))
    expect(validateBundle(outDir).findings).toEqual([`results.counts is null but ${RESULTS_NAME} can be counted`])
    const broken = bundle('{oops', { shard: '1/2' })
    expect(validateBundle(broken.outDir).findings[0]).toMatch(/cannot be counted/)
  })

  it('catches an extra file, a missing report and a directory in place of the report', () => {
    const { outDir } = bundle(playwrightReport(['expected']))
    writeFileSync(path.join(outDir, 'verdict.json'), '{"pass":true}')
    expect(validateBundle(outDir).findings).toEqual(['unexpected entry "verdict.json" in the bundle'])
    rmSync(path.join(outDir, 'verdict.json'))
    rmSync(path.join(outDir, RESULTS_NAME))
    expect(validateBundle(outDir).findings).toEqual([`${RESULTS_NAME} is missing`])
    mkdirSync(path.join(outDir, RESULTS_NAME))
    expect(validateBundle(outDir).findings).toEqual([`${RESULTS_NAME} is not a regular file`])
  })

  it('rejects a manifest that is missing, not JSON, too large or not in the format', () => {
    const dir = path.join(work, 'b')
    mkdirSync(dir)
    expect(validateBundle(dir).findings).toEqual([`${MANIFEST_NAME} is missing`])
    writeFileSync(path.join(dir, MANIFEST_NAME), '{')
    expect(validateBundle(dir).findings[0]).toMatch(/is not JSON/)
    writeFileSync(path.join(dir, MANIFEST_NAME), ' '.repeat(LIMITS.manifestBytes + 1))
    expect(validateBundle(dir).findings[0]).toMatch(/over the/)
    expect(validateBundle(path.join(work, 'nothing')).findings[0]).toMatch(/is not a directory/)
  })
})

describe('checkManifest', () => {
  const good = () => bundle(playwrightReport(['expected'])).manifest

  it('names unknown and missing keys, a wrong format, suite, runner, shard and outcome', () => {
    const m = { ...good(), extra: 1, format: 'erfana-proof-raw/2', runner: 'vitest', outcome: 'green', shard: { index: 2, total: 1 } }
    delete m.inputs
    const findings = checkManifest(m).join('\n')
    for (const text of ['unknown key "extra"', 'lacks "inputs"', 'format is', 'does not match suite', 'shard must be', 'outcome "green"']) {
      expect(findings).toContain(text)
    }
    expect(checkManifest({ ...good(), suite: 'nightly' }).join()).toContain('suite "nightly" is not known')
    expect(checkManifest([])).toEqual(['manifest is not a JSON object'])
  })

  it('checks every source field and the time', () => {
    const m = good()
    m.source = { ...m.source, sha: 'HEAD', runId: '0', prNumber: -1, repository: 'no-slash', job: 'a\nb' }
    m.createdAt = 'yesterday'
    const findings = checkManifest(m).join('\n')
    for (const k of ['source.sha', 'source.runId', 'source.prNumber', 'source.repository', 'source.job', 'createdAt']) expect(findings).toContain(k)
  })

  it('checks results and inputs entries', () => {
    const m = good()
    m.results = { ...m.results, file: '../x', sha256: 'z', counts: { total: -1 } }
    m.inputs = [{ name: '../blob.zip', sha256: 'a'.repeat(64), bytes: 1 }]
    const findings = checkManifest(m).join('\n')
    for (const text of ['results.file must be', 'results.sha256', 'results.counts must be', 'inputs[0]']) expect(findings).toContain(text)
  })
})

describe('checkSet, totals and validateRoot', () => {
  const manifests = (n, opts = {}) =>
    Array.from({ length: n }, (_, i) => bundle(playwrightReport(['expected']), { shard: `${i + 1}/${opts.total ?? n}`, root: 'root' }).manifest)

  it('passes a complete set from one commit and sums its counts', () => {
    const set = manifests(3)
    expect(checkSet(set, { suite: 'e2e-linux', shards: 3, sha: SHA })).toEqual([])
    expect(totals(set)).toMatchObject({ total: 3, passed: 3 })
  })

  it('fails a missing shard, a duplicate, a wrong total, a shard without results and mixed commits', () => {
    const set = manifests(2, { total: 3 })
    expect(checkSet(set, { suite: 'e2e-linux', shards: 3 })).toEqual(['e2e-linux shard 3/3 is missing'])
    expect(checkSet([...set, set[0]], { suite: 'e2e-linux', shards: 2 }).join('\n')).toMatch(/shard 1\/2 appears 2 times/)
    expect(checkSet(set, { suite: 'e2e-linux', shards: 2 }).join('\n')).toMatch(/says 3 shards, expected 2/)
    const empty = { ...set[0], results: null }
    expect(checkSet([empty], { suite: 'e2e-linux', shards: 3 })).toContain('e2e-linux shard 1/3 recorded no results')
    const other = { ...set[1], source: source(OTHER_SHA) }
    expect(checkSet([set[0], other], { suite: 'e2e-linux', shards: 3 }).join('\n')).toMatch(/2 different commits/)
    expect(checkSet(set, { suite: 'e2e-linux', shards: 3, sha: OTHER_SHA }).join('\n')).toMatch(/not all from/)
  })

  it('reads every bundle under a root, and wants each in its own named directory', () => {
    manifests(2)
    expect(validateRoot(path.join(work, 'root'))).toMatchObject({ findings: [] })
    rmSync(path.join(work, 'root', bundleName('e2e-linux', 2)), { recursive: true })
    const moved = bundle(playwrightReport(['expected']), { shard: '2/2', root: 'elsewhere' })
    const renamed = path.join(work, 'root', 'shard-two')
    mkdirSync(renamed)
    for (const f of [MANIFEST_NAME, RESULTS_NAME]) writeFileSync(path.join(renamed, f), readFileSync(path.join(moved.outDir, f)))
    rmSync(moved.outDir, { recursive: true })
    expect(validateRoot(path.join(work, 'root')).findings).toEqual([`shard-two: the directory should be named ${bundleName('e2e-linux', 2)}`])
    expect(() => validateRoot(path.join(work, 'none'))).toThrow(/is not a directory/)
  })
})

describe('the written schema', () => {
  it('lists the same keys, suites, runners and outcomes as the checker', () => {
    expect(SCHEMA.required).toEqual(MANIFEST_KEYS)
    expect(Object.keys(SCHEMA.properties)).toEqual(MANIFEST_KEYS)
    expect(SCHEMA.properties.format.const).toBe(FORMAT)
    expect(SCHEMA.properties.source.required).toEqual(SOURCE_KEYS)
    expect(SCHEMA.properties.suite.enum).toEqual(Object.keys(SUITES))
    expect(SCHEMA.properties.runner.enum).toEqual([...new Set(Object.values(SUITES))])
    expect(SCHEMA.properties.outcome.enum).toEqual(OUTCOMES)
    expect(SCHEMA.properties.shard.properties.total.maximum).toBe(LIMITS.shards)
    expect(SCHEMA.properties.inputs.maxItems).toBe(LIMITS.inputs)
    const results = SCHEMA.properties.results.oneOf[1]
    expect(results.properties.file.const).toBe(RESULTS_NAME)
    expect(results.properties.bytes.maximum).toBe(LIMITS.resultsBytes)
    expect(results.properties.counts.oneOf[1].required).toEqual(COUNT_KEYS)
  })
})

describe('the command', () => {
  const node = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_SHA: SHA } })

  it('builds then validates a complete set (exit 0), and reports a missing shard (exit 1)', () => {
    const report = path.join(work, 'report.json')
    writeFileSync(report, JSON.stringify(vitestReport([{ statuses: ['passed'] }])))
    const root = path.join(work, 'cli')
    const built = node('build', '--suite', 'unit', '--shard', '1/2', '--results', report, '--outcome', 'success', '--out', path.join(root, 'unit-shard-1'))
    expect(built.status).toBe(0)
    expect(built.stdout).toContain('total 1, passed 1')
    const ok = node('validate', root, '--suite', 'unit', '--shards', '1')
    expect(ok.status).toBe(1)
    expect(ok.stdout).toContain('says 2 shards, expected 1')
    const missing = node('validate', root, '--suite', 'unit', '--shards', '2')
    expect(missing.status).toBe(1)
    expect(missing.stdout).toContain('::error::unit shard 2/2 is missing')
    expect(node('build', '--suite', 'unit', '--shard', '2/2', '--out', path.join(root, 'unit-shard-2')).stdout).toContain('::warning::no vitest report')
  })

  it('passes a complete set and exits 2 on bad usage', () => {
    const root = path.join(work, 'cli')
    expect(node('build', '--suite', 'unit', '--shard', '1/1', '--out', path.join(root, 'unit-shard-1')).status).toBe(0)
    expect(node('validate', root).status).toBe(0)
    expect(run(['validate', root], { log: () => {} })).toBe(0)
    const bad = node('frobnicate')
    expect(bad.status).toBe(2)
    expect(bad.stderr).toContain('usage:')
    expect(node('validate', root, '--suite', 'unit').status).toBe(2)
  })
})
