// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The full local e2e run on a large Apple Silicon Mac, over two macOS VMs (macOS starts no third one).
 * `npm run test:e2e` with no arguments uses it; `scripts/e2e.mjs` decides.
 *
 *   1. `electron`, dealt out over both VMs with --shard. Each VM makes two passes: first the files with no
 *      OS-focus test, on {@link FREE_WORKERS} workers; then the files with one, on {@link FOCUS_WORKERS}. Focus
 *      tests take turns inside a VM (e2e/fixtures/osFocusLock.ts), so more workers would only queue there,
 *      and tests that share the lock would run out of their wait.
 *   2. `timing` and `perf`, on the first VM with the second one stopped, and only when `electron` passed –
 *      the order the project dependencies in playwright.config.ts give a one-VM run.
 *
 * Every test runs once, on the same settings as in one VM. Reports: .local/e2e-macos-vm/{1,2,timing}/.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** As in a one-VM run. With 5, and with 3, tests that race the app failed that pass with 2 (25 Dec 2026). */
export const FREE_WORKERS = 2
export const FOCUS_WORKERS = 2
const REPORTS = '.local/e2e-macos-vm'
/** Below this a second VM would take the first one's CPUs or memory; such a Mac keeps the one-VM run. */
export const MIN_HOST = { cpus: 14, memoryMb: 60_000 }

export const canRunTwo = ({ cpus, memoryMb }) => cpus >= MIN_HOST.cpus && memoryMb >= MIN_HOST.memoryMb

/** Split the spec files: those that name the OS-focus option or tag, and the rest. Together they are every file. */
export function splitByFocus(files) {
  const needsFocus = ({ text }) => /\bneedsOsFocus\b|@os-focus|\bOS_FOCUS_TAG\b/.test(text)
  return {
    focus: files.filter(needsFocus).map(({ name }) => name),
    free: files.filter((file) => !needsFocus(file)).map(({ name }) => name),
  }
}

/** A file name as a regular expression that matches only itself, with no space: the VM script splits a pass at spaces. */
const exactly = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s/g, '\\s')

/** The Playwright arguments of one VM's two passes. A file argument is a regular expression for Playwright. */
export function passesFor(shard, total, { free, focus }) {
  const pass = (files, workers) => [`--shard=${shard}/${total}`, `--workers=${workers}`, ...files.map((name) => `e2e/${exactly(name)}$`)]
  return [pass(free, FREE_WORKERS), pass(focus, FOCUS_WORKERS)]
}

/**
 * What is wrong with the tests the VMs ran, or null. Playwright ends a sharded run that found no test at all with
 * success, so the exit codes alone do not prove that a test ran: this reads each pass's line of
 * e2e/reporters/balanced-shards.ts and wants every pass on every VM, with the shards adding up to the whole.
 */
export function dealtProblem(outputs, passes = 2) {
  const dealt = outputs.map((lines) =>
    lines.flatMap((line) => {
      const match = /\[balanced-shards\] shard \d+\/\d+: (\d+) of (\d+) tests/.exec(line)
      return match ? [{ kept: Number(match[1]), total: Number(match[2]) }] : []
    })
  )
  for (let pass = 0; pass < passes; pass += 1) {
    const shards = dealt.map((vm) => vm[pass])
    if (dealt.some((vm) => vm.length !== passes)) return 'a VM did not report the tests of every pass'
    const total = shards[0].total
    if (total === 0) return `pass ${pass + 1} found no tests`
    const kept = shards.reduce((sum, shard) => sum + shard.kept, 0)
    if (shards.some((shard) => shard.total !== total) || kept !== total) return `pass ${pass + 1} ran ${kept} of ${total} tests`
  }
  return null
}

function specFiles(root) {
  const dir = path.join(root, 'e2e')
  return fs
    .readdirSync(dir, { recursive: true })
    .map((name) => String(name).replaceAll(path.sep, '/'))
    .filter((name) => name.endsWith('.e2e.ts') && !name.includes('node_modules/'))
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }))
}

/** Run scripts/e2e-macos-vm.sh with each output line labelled and, when asked, kept; resolves to its exit code. */
function vmRun(root, label, args, env, kept = []) {
  return new Promise((resolve) => {
    const child = spawn('/bin/bash', [path.join(root, 'scripts', 'e2e-macos-vm.sh'), ...args], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', (line) => {
        kept.push(line)
        console.log(`[${label}] ${line}`)
      })
    }
    child.on('error', (error) => {
      console.error(`[${label}] could not start: ${error.message}`)
      resolve(1)
    })
    child.on('close', (code) => resolve(code ?? 1))
  })
}

/**
 * Take a VM lock of scripts/e2e-macos-vm.sh (a folder with the owner's pid) and return the function that frees it.
 * Waits while its owner lives.
 */
export async function takeLock(dir, { pid = process.pid, wait = 10_000 } = {}) {
  const pidFile = path.join(dir, 'pid')
  const owner = () => (fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : null)
  const alive = (id) => spawnSync('kill', ['-0', String(id)], { stdio: 'ignore' }).status === 0
  // The run ignores Ctrl-C while its VM scripts stop their VMs; here nothing runs yet, so it may just end.
  const quit = () => process.exit(130)
  process.on('SIGINT', quit)
  for (;;) {
    try {
      fs.mkdirSync(dir)
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const id = owner()
      if (id && !alive(id)) fs.rmSync(dir, { recursive: true, force: true })
      else await sleep(wait)
    }
  }
  fs.writeFileSync(pidFile, `${pid}\n`)
  process.off('SIGINT', quit)
  return () => {
    if (owner() === pid) fs.rmSync(dir, { recursive: true, force: true })
  }
}

export async function main(root) {
  const first = process.env.ERFANA_E2E_VM || 'erfana-e2e'
  const second = `${first}-2`
  const lock = process.env.ERFANA_E2E_VM_LOCK || path.join(os.homedir(), '.erfana-e2e-vm.lock')
  const tart = (...args) => spawnSync('tart', args, { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0
  const has = (vm) => spawnSync('tart', ['get', vm], { stdio: 'ignore' }).status === 0
  // The first run ever downloads the image and creates the first VM: let the one-VM script do that.
  if (!has(first)) return vmRun(root, 'vm', [], {})
  if (!has(second)) {
    console.log(`Creating the second VM '${second}' as a copy of '${first}' (the copy shares its disk blocks).`)
    if (!tart('clone', first, second) || !tart('set', second, '--random-mac')) return 1
  }
  const size = {
    ERFANA_E2E_VM_CPU: String(Math.floor(os.cpus().length / 2)),
    ERFANA_E2E_VM_MEMORY: String(Math.min(32_768, Math.floor(os.totalmem() / 1024 ** 2 / 4))),
  }
  const files = splitByFocus(specFiles(root))
  const outputs = [[], []]
  const codes = await Promise.all(
    [first, second].map((vm, i) =>
      vmRun(root, `vm ${i + 1}`, ['--project=electron'], {
        ...size,
        ERFANA_E2E_VM: vm,
        ERFANA_E2E_VM_LOCK: i === 0 ? lock : `${lock}-2`,
        ERFANA_E2E_VM_REPORT_DIR: `${REPORTS}/${i + 1}`,
        ERFANA_E2E_VM_PASSES: passesFor(i + 1, 2, files).map((pass) => pass.join(' ')).join('\n'),
      }, outputs[i])
    )
  )
  if (codes.some((code) => code !== 0)) {
    console.error('The electron project failed, so the timing and perf projects did not run (as in a one-VM run).')
    return 1
  }
  const problem = dealtProblem(outputs)
  if (problem) {
    console.error(`The two VMs did not run the whole electron project: ${problem}.`)
    return 1
  }
  // --no-deps drops the order between the two projects, so one worker in all: a timing test must never run beside a perf test.
  // The second VM's lock is held meanwhile, or another run on this Mac could start its tests there beside the timing tests.
  const release = await takeLock(`${lock}-2`)
  try {
    return await vmRun(root, 'timing', ['--project=timing', '--project=perf', '--no-deps', '--workers=1'], {
      ...size,
      ERFANA_E2E_VM: first,
      ERFANA_E2E_VM_LOCK: lock,
      ERFANA_E2E_VM_REPORT_DIR: `${REPORTS}/timing`,
    })
  } finally {
    release()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Ctrl-C reaches the VM scripts too (same process group); stay alive while they stop their VMs.
  process.on('SIGINT', () => {})
  process.exitCode = await main(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
}
