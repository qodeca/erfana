// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { PS_ARGS, PS_ARGS_LINUX, ProcessSnapshot, parsePsProcesses, posixQueryFor } from './processSnapshot'

describe('the ps snapshot of macOS and Linux (#530 slice 4, SEC-4)', () => {
  it('parses pid, ppid, pgid, tpgid and a command name that may hold spaces', () => {
    const out = [
      '    1     0     1     0 /sbin/launchd',
      ' 2000     1  2000  3000 -zsh',
      ' 3001  3000  3000  3000 /Applications/My App.app/Contents/MacOS/node',
      'garbage line',
      ' 77 1 77 -1 kworker/0:1',
      ''
    ].join('\n')
    expect(parsePsProcesses(out)).toEqual([
      { pid: 1, ppid: 0, pgid: 1, tpgid: 0, name: '/sbin/launchd', commandLine: '' },
      { pid: 2000, ppid: 1, pgid: 2000, tpgid: 3000, name: '-zsh', commandLine: '' },
      { pid: 3001, ppid: 3000, pgid: 3000, tpgid: 3000, name: '/Applications/My App.app/Contents/MacOS/node', commandLine: '' },
      { pid: 77, ppid: 1, pgid: 77, tpgid: -1, name: 'kworker/0:1', commandLine: '' }
    ])
    expect(parsePsProcesses('')).toEqual([])
  })

  it('on Linux names a process by argv[0], not by its main thread (Node renames that MainThread), and keeps the command line', () => {
    const out = [
      ' 2000  1000  2000  3000 -bash',
      ' 3000  2000  3000  3000 /bin/sh /work/.e2e-temp/agent-launcher.sh',
      ' 3001  3000  3000  3000 /usr/local/bin/node /work/.e2e-temp/agent.cjs --flag',
      ' 3002  3000  3000  3000 node',
      '   77     2     0    -1 [kworker/0:1]',
      ''
    ].join('\n')
    expect(parsePsProcesses(out, 'args')).toEqual([
      { pid: 2000, ppid: 1000, pgid: 2000, tpgid: 3000, name: '-bash', commandLine: '-bash' },
      { pid: 3000, ppid: 2000, pgid: 3000, tpgid: 3000, name: '/bin/sh', commandLine: '/bin/sh /work/.e2e-temp/agent-launcher.sh' },
      { pid: 3001, ppid: 3000, pgid: 3000, tpgid: 3000, name: '/usr/local/bin/node', commandLine: '/usr/local/bin/node /work/.e2e-temp/agent.cjs --flag' },
      { pid: 3002, ppid: 3000, pgid: 3000, tpgid: 3000, name: 'node', commandLine: 'node' },
      { pid: 77, ppid: 2, pgid: 0, tpgid: -1, name: '[kworker/0:1]', commandLine: '[kworker/0:1]' }
    ])
  })

  it('on Linux runs ps for the command line and parses argv[0]', async () => {
    const exec = vi.fn(async () => ({ stdout: ' 5 1 5 5 /usr/bin/node agent.cjs\n' }))
    const snapshot = new ProcessSnapshot(exec, () => 42, posixQueryFor('linux'))
    if (process.platform === 'win32') {
      await expect(snapshot.read(0)).rejects.toThrow('ps is not available')
      return
    }
    await expect(snapshot.read(0)).resolves.toEqual({
      rows: [{ pid: 5, ppid: 1, pgid: 5, tpgid: 5, name: '/usr/bin/node', commandLine: '/usr/bin/node agent.cjs' }],
      takenAtMs: 42
    })
    const [, args] = exec.mock.calls[0] as unknown as [string, string[]]
    expect(args).toEqual([...PS_ARGS_LINUX])
  })

  it('runs ps by absolute path with static arguments, a timeout and a fixed cwd', async () => {
    const exec = vi.fn(async () => ({ stdout: ' 5 1 5 5 node\n' }))
    const snapshot = new ProcessSnapshot(exec, () => 42, posixQueryFor('darwin'))
    if (process.platform === 'win32') {
      await expect(snapshot.read(0)).rejects.toThrow('ps is not available')
      return
    }
    await expect(snapshot.read(0)).resolves.toEqual({ rows: [{ pid: 5, ppid: 1, pgid: 5, tpgid: 5, name: 'node', commandLine: '' }], takenAtMs: 42 })
    const [file, args, options] = exec.mock.calls[0] as unknown as [string, string[], { timeout: number; cwd: string }]
    expect(['/bin/ps', '/usr/bin/ps']).toContain(file)
    expect(args).toEqual([...PS_ARGS])
    expect(options).toMatchObject({ cwd: '/', timeout: expect.any(Number) })
  })
})
