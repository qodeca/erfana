// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROJECTS,
  INTEL_MAC_FALLBACK_NOTICE,
  WINDOWS_FALLBACK_NOTICE,
  WINDOWS_VM_READY,
  hasProject,
  main,
  planRun,
  runStep,
  splitShow,
  withDefaultProjects,
} from './e2e.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = '/repo'
const NODE = '/usr/bin/node'
const CLI = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js')
const DEFAULTS = ['--project=electron', '--project=timing', '--project=perf']
const quiet = { log: () => {}, error: () => {} }

const plan = (argv, platform, extra = {}) =>
  planRun(argv, { platform, arch: 'arm64', execPath: NODE, root: ROOT, ...extra })

/** Every argument that would reach Playwright or a runner script. */
const allArgs = (p) => p.steps.flatMap((s) => s.args)

describe('splitShow', () => {
  it('removes --show wherever it is and reports it', () => {
    expect(splitShow(['e2e/a.e2e.ts', '--show', '-g', 'x'])).toEqual({ show: true, rest: ['e2e/a.e2e.ts', '-g', 'x'] })
    expect(splitShow(['--show', '--show'])).toEqual({ show: true, rest: [] })
  })

  it('leaves the arguments alone without --show', () => {
    expect(splitShow(['--workers=1', '--showx'])).toEqual({ show: false, rest: ['--workers=1', '--showx'] })
  })
})

describe('default projects', () => {
  it('sees both --project forms', () => {
    expect(hasProject(['--project', 'electron'])).toBe(true)
    expect(hasProject(['--project=perf'])).toBe(true)
    expect(hasProject(['e2e/a.e2e.ts', '--projects'])).toBe(false)
  })

  it('adds electron, timing and perf only when no project is chosen', () => {
    expect(withDefaultProjects(['e2e/a.e2e.ts'])).toEqual([...DEFAULTS, 'e2e/a.e2e.ts'])
    expect(withDefaultProjects(['--project=visual', 'x'])).toEqual(['--project=visual', 'x'])
  })

  it('matches the list the Linux, macOS and Windows runner scripts add', () => {
    for (const script of ['e2e-linux.sh', 'e2e-macos-vm.sh']) {
      const text = readFileSync(path.join(REPO, 'scripts', script), 'utf8')
      expect(text, script).toContain(`args=(${DEFAULT_PROJECTS.map((p) => `"--project=${p}"`).join(' ')} `)
    }
    const ps1 = readFileSync(path.join(REPO, 'scripts', 'e2e-windows-vm.ps1'), 'utf8')
    expect(ps1, 'e2e-windows-vm.ps1').toContain(`@(${DEFAULT_PROJECTS.map((p) => `'--project=${p}'`).join(', ')})`)
  })

  // The VMs get the files without git data, so file-freshness-latency.timing.e2e.ts cannot ask git there (#691).
  it('gives both VMs the commit under test', () => {
    const script = (name) => readFileSync(path.join(REPO, 'scripts', name), 'utf8')
    expect(script('e2e-macos-vm.sh')).toContain('ERFANA_E2E_COMMIT "$COMMIT"')
    expect(script('e2e-windows-vm.ps1')).toContain("$passEnv['ERFANA_E2E_COMMIT'] = \"$commit\"")
  })

  it('matches the projects test:e2e:no-build runs', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))
    expect(pkg.scripts['test:e2e:no-build']).toBe(`playwright test ${DEFAULTS.join(' ')}`)
  })
})

describe('planRun – headless by default', () => {
  it('runs the Docker runner on Linux with the arguments unchanged', () => {
    const p = plan(['--project=electron', 'e2e/a.e2e.ts', '-g', 'Save it', '--workers=2'], 'linux')
    expect(p.mode).toBe('vm')
    expect(p.notice).toBeUndefined()
    expect(p.steps).toEqual([
      {
        command: 'bash',
        args: [path.join(ROOT, 'scripts', 'e2e-linux.sh'), '--project=electron', 'e2e/a.e2e.ts', '-g', 'Save it', '--workers=2'],
        shell: false,
      },
    ])
  })

  it('macOS on a Mac with room for two VMs: splits the plain full run, and only that', () => {
    const big = { platform: 'darwin', arch: 'arm64', execPath: '/node', root: ROOT, host: { cpus: 18, memoryMb: 131_072 } }
    expect(planRun([], big).steps).toEqual([{ command: '/node', args: [path.join(ROOT, 'scripts', 'e2e-macos-vms.mjs')], shell: false }])
    for (const run of [planRun(['--project=electron'], big), planRun([], { ...big, host: { cpus: 10, memoryMb: 32_768 } })]) {
      expect(run.steps[0].args[0]).toBe(path.join(ROOT, 'scripts', 'e2e-macos-vm.sh'))
    }
  })

  it('runs the Tart runner on an Apple Silicon Mac and leaves the defaults to it', () => {
    const p = plan(['e2e/a.e2e.ts', '--repeat-each=3'], 'darwin')
    expect(p.mode).toBe('vm')
    expect(p.steps).toEqual([
      { command: 'bash', args: [path.join(ROOT, 'scripts', 'e2e-macos-vm.sh'), 'e2e/a.e2e.ts', '--repeat-each=3'], shell: false },
    ])
  })

  it('falls back to the desktop on an Intel Mac, with one line', () => {
    const p = plan([], 'darwin', { arch: 'x64' })
    expect(p.mode).toBe('native')
    expect(p.notice).toBe(INTEL_MAC_FALLBACK_NOTICE)
  })

  it('falls back to the desktop on Windows when the Hyper-V runner is switched off', () => {
    const p = plan(['e2e/a.e2e.ts'], 'win32', { windowsVmReady: false })
    expect(p.mode).toBe('native')
    expect(p.notice).toBe(WINDOWS_FALLBACK_NOTICE)
    expect(p.notice).toContain('docs/testing/e2e-testing.md')
    expect(p.steps[0]).toEqual({ command: 'npm', args: ['run', 'build:e2e'], shell: true })
    expect(p.steps[1]).toEqual({ command: NODE, args: [CLI, 'test', ...DEFAULTS, 'e2e/a.e2e.ts'], shell: false })
  })

  it('runs the Hyper-V runner through PowerShell, switched on by default', () => {
    expect(WINDOWS_VM_READY).toBe(true)
    expect(plan([], 'win32').mode).toBe('vm')
    const p = plan(['--project=electron', '-g', 'a b'], 'win32', { windowsVmReady: true })
    expect(p.mode).toBe('vm')
    expect(p.steps).toEqual([
      {
        command: 'powershell.exe',
        args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'e2e-windows-vm.ps1'), '--project=electron', '-g', 'a b'],
        shell: false,
      },
    ])
  })

  it('runs on the desktop, with a line, on a platform with no runner', () => {
    const p = plan([], 'freebsd')
    expect(p.mode).toBe('native')
    expect(p.notice).toContain('freebsd')
  })
})

describe('planRun – --show', () => {
  for (const platform of ['linux', 'darwin', 'win32']) {
    it(`runs natively on ${platform}, builds first and never passes --show on`, () => {
      const p = plan(['--show', '--project=electron', 'e2e/a.e2e.ts', '--show'], platform, { windowsVmReady: true })
      expect(p.mode).toBe('native')
      expect(p.notice).toBeUndefined()
      expect(p.steps).toEqual([
        { command: 'npm', args: ['run', 'build:e2e'], shell: platform === 'win32' },
        { command: NODE, args: [CLI, 'test', '--project=electron', 'e2e/a.e2e.ts'], shell: false },
      ])
      expect(allArgs(p)).not.toContain('--show')
    })
  }

  it('adds the default projects when none is chosen', () => {
    expect(plan(['--show'], 'darwin').steps[1].args).toEqual([CLI, 'test', ...DEFAULTS])
  })

  it('never passes --show to a VM runner either', () => {
    for (const platform of ['linux', 'darwin']) expect(allArgs(plan(['x', '--show'], platform))).not.toContain('--show')
  })
})

describe('main', () => {
  it('runs the steps in order, prints the notice and stops at the first failure', async () => {
    const ran = []
    const lines = []
    // An Intel Mac: a fallback run, so there is a notice to print and native steps to stop.
    const code = await main(['e2e/a.e2e.ts'], {
      platform: 'darwin',
      arch: 'x64',
      root: ROOT,
      execPath: NODE,
      log: { log: (l) => lines.push(l), error: () => {} },
      run: async (step) => {
        ran.push(step.command)
        return step.command === 'npm' ? 2 : 0
      },
    })
    expect(code).toBe(2)
    expect(ran).toEqual(['npm'])
    expect(lines).toEqual([INTEL_MAC_FALLBACK_NOTICE])
  })

  it('returns 0 when every step passes', async () => {
    const code = await main(['--show'], { platform: 'linux', arch: 'x64', root: ROOT, execPath: NODE, log: quiet, run: async () => 0 })
    expect(code).toBe(0)
  })
})

describe('runStep', () => {
  const fakeSpawn = (emit) => (command, args, opts) => {
    const child = new EventEmitter()
    fakeSpawn.last = { command, args, opts }
    process.nextTick(() => emit(child))
    return child
  }

  it('inherits the terminal and passes the exit code through', async () => {
    const spawnFn = fakeSpawn((c) => c.emit('exit', 7, null))
    const code = await runStep({ command: 'bash', args: ['x'], shell: false }, { cwd: ROOT, spawnFn, log: quiet })
    expect(code).toBe(7)
    expect(fakeSpawn.last.opts).toEqual({ cwd: ROOT, stdio: 'inherit', shell: false })
  })

  it('reports 1 for a signal and for a command that does not start', async () => {
    expect(await runStep({ command: 'a', args: [] }, { spawnFn: fakeSpawn((c) => c.emit('exit', null, 'SIGTERM')), log: quiet })).toBe(1)
    const errors = []
    const spawnFn = fakeSpawn((c) => c.emit('error', new Error('ENOENT')))
    expect(await runStep({ command: 'nope', args: [] }, { spawnFn, log: { log: () => {}, error: (l) => errors.push(l) } })).toBe(1)
    expect(errors[0]).toContain('nope')
  })
})
