// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Plants one bug at a time in a throw-away clone and records which check catches it.
 *
 *   node scripts/planted-bugs/run.mjs --bugs <bugs.json> --out <dir> [--ref <commit>] [--only M01,E02] [--e2e | --e2e-only | --vm-spec | --docker-spec] [--lanes 2]
 *
 * The clone lives in .local/planted-bugs/ and is deleted at the end (SDLC.md § One folder, one
 * branch, one pull request). Nothing is planted in the checkout itself. The first entry, CLEAN,
 * has no bug: a test that fails there too is noise and never counts as a catch.
 *
 * --e2e runs the whole `electron` project in Docker (scripts/e2e-linux.sh). On Apple silicon that is
 * the stock engine, where the tests of Erfana's own engine fail even without a bug; --vm-spec runs a
 * bug's `expectedSpec` file in the macOS VM (scripts/e2e-macos-vm.sh), which has the own engine, and
 * --docker-spec runs it in Docker, for a bug only Linux shows.
 *
 * Results: <out>/<id>.json, one per bug. A finished bug is not run again.
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const { values: opts } = parseArgs({
  options: {
    bugs: { type: 'string' },
    out: { type: 'string' },
    ref: { type: 'string', default: 'HEAD' },
    only: { type: 'string' },
    e2e: { type: 'boolean', default: false },
    'e2e-only': { type: 'boolean', default: false },
    'vm-spec': { type: 'boolean', default: false },
    'docker-spec': { type: 'boolean', default: false },
    lanes: { type: 'string', default: '1' },
  },
})
if (!opts.bugs || !opts.out) {
  console.error('Usage: run.mjs --bugs <bugs.json> --out <dir> [--ref <commit>] [--only ids] [--e2e | --e2e-only] [--lanes n]')
  process.exit(2)
}

const specOnly = opts['vm-spec'] || opts['docker-spec']
const usesDocker = opts.e2e || opts['e2e-only'] || opts['docker-spec']
const only = opts.only ? new Set(opts.only.split(',')) : null
const all = [{ id: 'CLEAN', area: 'none' }, ...JSON.parse(fs.readFileSync(opts.bugs, 'utf8'))]
const badId = all.find(({ id }) => !/^[A-Za-z0-9_-]+$/.test(id)) // an id becomes a file name
if (badId) throw new Error(`Not a usable bug id: ${badId.id}`)
const lanes = Number(opts.lanes)
const unknown = [...(only ?? [])].filter((id) => !all.some((bug) => bug.id === id))
if (unknown.length > 0 || !Number.isInteger(lanes) || lanes < 1) {
  console.error(unknown.length > 0 ? `No such bug: ${unknown.join(', ')}` : '--lanes must be a whole number of 1 or more')
  process.exit(2)
}
const outDir = path.resolve(opts.out)
fs.mkdirSync(outDir, { recursive: true })
// One results directory holds one commit, bug set and mode: finished bugs are kept, and mixed ones would prove nothing.
const commit = execFileSync('git', ['-C', root, 'rev-parse', opts.ref]).toString().trim()
const bugSet = createHash('sha256').update(fs.readFileSync(opts.bugs)).digest('hex')
const setup = `${commit} ${bugSet} ${['e2e', 'e2e-only', 'vm-spec', 'docker-spec'].filter((mode) => opts[mode]).join(' ') || 'unit'}\n`
const setupFile = path.join(outDir, 'setup.txt')
const found = fs.existsSync(setupFile) ? fs.readFileSync(setupFile, 'utf8') : fs.readdirSync(outDir).length > 0 ? 'unknown' : setup
if (found !== setup) {
  console.error(`${outDir} holds results of another commit, bug set or mode: ${found.trim()}`)
  process.exit(2)
}
fs.writeFileSync(setupFile, setup)
const queue = all.filter((bug) => (!only || only.has(bug.id)) && !fs.existsSync(path.join(outDir, `${bug.id}.json`)))

/** Run a command in a clone; the log goes to a file. Resolves to its exit code. */
function run(command, args, cwd, logFile, env = {}) {
  return new Promise((resolve) => {
    const log = fs.openSync(logFile, 'w')
    const child = spawn(command, args, { cwd, stdio: ['ignore', log, log], env: { ...process.env, ...env } })
    const finish = (code) => {
      fs.closeSync(log)
      resolve(code)
    }
    child.on('error', () => finish(127))
    child.on('exit', (code) => finish(code ?? 1))
  })
}

function makeClone(lane) {
  const dir = path.join(root, '.local', 'planted-bugs', `clone-${process.pid}-${lane}`)
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  fs.mkdirSync(dir) // fails when it exists: only a folder this run made may be deleted at the end
  clones.push(dir)
  execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', root, dir])
  execFileSync('git', ['-C', dir, 'checkout', '--quiet', '--detach', commit])
  // Some tests read the origin address to recognise an Erfana checkout; a clone's origin is a local path.
  execFileSync('git', ['-C', dir, 'remote', 'set-url', 'origin', execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin']).toString().trim()])
  // Copy-on-write where the disk supports it, so the copy costs neither time nor space.
  const copyArgs = process.platform === 'darwin' ? ['-cR'] : ['-R', '--reflink=auto']
  execFileSync('cp', [...copyArgs, path.join(root, 'node_modules'), path.join(dir, 'node_modules')])
  return dir
}

/** The Docker volumes scripts/e2e-linux.sh makes for a checkout, named by a hash of its path. */
function removeVolumes(dir) {
  const key = createHash('sha256').update(dir).digest('hex').slice(0, 8)
  const names = ['node-modules', 'out', 'temp', 'npm-cache'].map((part) => `erfana-e2e-${part}-${key}`)
  spawnSync('docker', ['volume', 'rm', '--force', ...names], { stdio: 'ignore' })
}

function plant(dir, bug) {
  if (!bug.file) return
  const target = path.join(dir, bug.file)
  if (!target.startsWith(dir + path.sep)) throw new Error(`${bug.id}: ${bug.file} is outside the clone`)
  const before = fs.readFileSync(target, 'utf8')
  if (before.split(bug.find).length !== 2) throw new Error(`${bug.id}: the text to replace must occur exactly once in ${bug.file}`)
  fs.writeFileSync(target, before.replace(bug.find, () => bug.replace))
}

/** Failing tests of a vitest JSON report, as "file > test". A missing report, or one in which no test ran, is an unusable run, never "no failures". */
function vitestFailures(file, dir) {
  if (!fs.existsSync(file)) return null
  const suites = JSON.parse(fs.readFileSync(file, 'utf8')).testResults
  if (!suites.some((suite) => suite.assertionResults.some(({ status }) => status === 'passed' || status === 'failed'))) return null
  return suites.flatMap((suite) => {
    const name = path.relative(fs.realpathSync(dir), suite.name)
    const failed = suite.assertionResults.filter((test) => test.status === 'failed').map((test) => `${name} > ${test.fullName}`)
    return failed.length === 0 && suite.status === 'failed' ? [`${name} > (file did not load)`] : failed
  })
}

async function checkBug(dir, bug) {
  execFileSync('git', ['-C', dir, 'checkout', '--quiet', '--', '.'])
  plant(dir, bug)
  const log = (name) => path.join(outDir, `${bug.id}.${name}.log`)
  const report = path.join(outDir, `${bug.id}.vitest.json`)
  const result = { id: bug.id, checks: {} }
  if (!opts['e2e-only'] && !specOnly) {
    for (const script of ['lint:check', 'lint:css', 'typecheck']) {
      result.checks[script] = (await run('npm', ['run', script], dir, log(script.replace(':', '-')))) === 0 ? 'pass' : 'fail'
    }
    const unit = await run('npx', ['vitest', '--run', '--reporter=json', `--outputFile=${report}`], dir, log('unit'))
    result.checks.unit = unit === 0 ? 'pass' : 'fail'
    result.unitFailures = vitestFailures(report, dir)
  }
  if (usesDocker || opts['vm-spec']) {
    const specs = [...new Set(all.map((entry) => entry.expectedSpec).filter(Boolean))]
    const e2eArgs = [opts['vm-spec'] ? 'scripts/e2e-macos-vm.sh' : 'scripts/e2e-linux.sh', '--project=electron']
    if (specOnly) e2eArgs.push(...(bug.expectedSpec ? [bug.expectedSpec] : specs))
    const e2e = await run('bash', e2eArgs, dir, log('e2e'))
    result.checks.e2e = e2e === 0 ? 'pass' : 'fail'
    const text = stripVTControlCharacters(fs.readFileSync(log('e2e'), 'utf8'))
    result.e2eRan = /^ +\d+ (passed|failed)/m.test(text)
    result.e2eFailures = [...new Set([...text.matchAll(/^\s+\[electron\] › (.+?)\s*─*$/gm)].map((match) => match[1].trim()))]
  }
  fs.writeFileSync(path.join(outDir, `${bug.id}.json`), `${JSON.stringify(result, null, 2)}\n`)
  console.log(`${bug.id}: ${JSON.stringify(result.checks)} unit failures: ${result.unitFailures?.length ?? '-'}, e2e failures: ${result.e2eFailures?.length ?? '-'}`)
}

const clones = []
const removeClones = () =>
  clones.forEach((dir) => {
    if (usesDocker) removeVolumes(dir)
    fs.rmSync(dir, { recursive: true, force: true })
  })
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    removeClones()
    process.exit(1)
  })
}

async function lane(index) {
  const dir = makeClone(index)
  for (let bug = queue.shift(); bug; bug = queue.shift()) await checkBug(dir, bug)
}

try {
  // Every lane ends before a clone is removed, also when another lane failed.
  const ended = await Promise.allSettled(Array.from({ length: lanes }, (_, index) => lane(index)))
  for (const { reason } of ended.filter(({ status }) => status === 'rejected')) {
    console.error(reason)
    process.exitCode = 1
  }
} finally {
  removeClones()
}
