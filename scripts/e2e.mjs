// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `npm run test:e2e [-- <playwright args>]` – the Playwright Electron suite, headless by default.
 *
 *   Linux    scripts/e2e-linux.sh      (Docker, xvfb)
 *   macOS    scripts/e2e-macos-vm.sh   (Tart VM; Apple Silicon only, an Intel Mac runs on the desktop);
 *            with no arguments on a large Mac, scripts/e2e-macos-vms.mjs (two such VMs)
 *   Windows  scripts/e2e-windows-vm.ps1 (Hyper-V VM) while WINDOWS_VM_READY is true; when it
 *            is false it prints one line and runs on the desktop
 *
 * `--show`, anywhere in the arguments, runs on this machine's own screen instead:
 * `npm run build:e2e`, then `playwright test`. The flag is removed before anything reaches
 * Playwright, which rejects options it does not know. Every other argument passes through
 * unchanged. With no `--project` argument the native run adds DEFAULT_PROJECTS; the VM and
 * Docker runners add the same list themselves (scripts/e2e.test.mjs checks the lists match).
 *
 * CI does not use this file: the workflows call scripts/e2e-linux.sh or `npx playwright test`.
 */
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { canRunTwo } from './e2e-macos-vms.mjs'

export const SHOW_FLAG = '--show'
export const DEFAULT_PROJECTS = ['electron', 'timing', 'perf']

/**
 * The one switch for Windows: true since scripts/e2e-windows-vm.ps1 ran the full suite end to
 * end (2026-12-19), so a plain `npm run test:e2e` on Windows runs in the Hyper-V VM. False
 * sends it back to the desktop with WINDOWS_FALLBACK_NOTICE.
 */
export const WINDOWS_VM_READY = true

export const WINDOWS_FALLBACK_NOTICE =
  'headless Windows runs need the Hyper-V VM – see docs/testing/e2e-testing.md; running on the desktop as with --show'
export const INTEL_MAC_FALLBACK_NOTICE =
  'headless macOS runs need the Tart VM, which needs Apple Silicon – see docs/testing/e2e-testing.md; running on the desktop as with --show'

/** Split the arguments into the `--show` choice and the arguments for Playwright. */
export function splitShow(argv) {
  const rest = argv.filter((arg) => arg !== SHOW_FLAG)
  return { show: rest.length !== argv.length, rest }
}

/** True when the arguments already choose a project (`--project x` or `--project=x`), as the runner scripts test. */
export function hasProject(args) {
  return args.some((arg) => arg === '--project' || arg.startsWith('--project='))
}

/** The arguments with the default projects in front when none is chosen. */
export function withDefaultProjects(args) {
  return hasProject(args) ? [...args] : [...DEFAULT_PROJECTS.map((p) => `--project=${p}`), ...args]
}

/** The two native steps: the e2e build, then Playwright through its own CLI (no shell, so no quoting). */
export function nativeSteps(args, { platform, execPath, root }) {
  return [
    // npm is npm.cmd on Windows, which spawn runs only through a shell; the arguments are fixed.
    { command: 'npm', args: ['run', 'build:e2e'], shell: platform === 'win32' },
    {
      command: execPath,
      args: [path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...withDefaultProjects(args)],
      shell: false,
    },
  ]
}

/**
 * Decide what to run. Returns `{ mode: 'vm' | 'native', notice?, steps }`, where each step
 * is `{ command, args, shell }` and the steps run in order until one fails.
 */
export function planRun(argv, { platform, arch, execPath = process.execPath, root, windowsVmReady = WINDOWS_VM_READY, host = { cpus: 0, memoryMb: 0 } }) {
  const { show, rest } = splitShow(argv)
  const native = (notice) => ({ mode: 'native', notice, steps: nativeSteps(rest, { platform, execPath, root }) })
  if (show) return native()

  if (platform === 'linux') {
    return { mode: 'vm', steps: [{ command: 'bash', args: [path.join(root, 'scripts', 'e2e-linux.sh'), ...rest], shell: false }] }
  }
  if (platform === 'darwin') {
    if (arch !== 'arm64') return native(INTEL_MAC_FALLBACK_NOTICE)
    // Any argument picks tests or settings for one Playwright run, so only the plain full run is split.
    if (rest.length === 0 && canRunTwo(host)) {
      return { mode: 'vm', steps: [{ command: execPath, args: [path.join(root, 'scripts', 'e2e-macos-vms.mjs')], shell: false }] }
    }
    return { mode: 'vm', steps: [{ command: 'bash', args: [path.join(root, 'scripts', 'e2e-macos-vm.sh'), ...rest], shell: false }] }
  }
  if (platform === 'win32') {
    if (!windowsVmReady) return native(WINDOWS_FALLBACK_NOTICE)
    const script = path.join(root, 'scripts', 'e2e-windows-vm.ps1')
    return {
      mode: 'vm',
      steps: [{ command: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...rest], shell: false }],
    }
  }
  // Any other platform has no headless runner; run on the desktop.
  return native(`no headless runner for ${platform}; running on the desktop as with --show`)
}

/** Run one step with the terminal attached; resolve to its exit code (1 when it died on a signal or did not start). */
export function runStep(step, { cwd, spawnFn = spawn, log = console } = {}) {
  return new Promise((resolve) => {
    const child = spawnFn(step.command, step.args, { cwd, stdio: 'inherit', shell: step.shell })
    child.on('error', (err) => {
      log.error(`Could not start ${step.command}: ${err.message}`)
      resolve(1)
    })
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
  })
}

export async function main(argv, { platform, arch, root, execPath = process.execPath, host, run = runStep, log = console }) {
  const plan = planRun(argv, { platform, arch, execPath, root, host })
  if (plan.notice) log.log(plan.notice)
  for (const step of plan.steps) {
    const code = await run(step, { cwd: root, log })
    if (code !== 0) return code
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  // Ctrl-C reaches the child too (same process group); stay alive to report its exit code.
  process.on('SIGINT', () => {})
  process.exitCode = await main(process.argv.slice(2), { platform: process.platform, arch: process.arch, root, host: { cpus: os.cpus().length, memoryMb: os.totalmem() / 1024 ** 2 } })
}
