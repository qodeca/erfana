// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { descendantsOf, procCwd, readBootTimeMs, readProcTable } from './procfs'

/** A `/proc/<pid>/stat` line: only the fields that matter hold real values. */
const stat = (pid: number, name: string, ppid: number, startTicks: number): string =>
  `${pid} (${name}) S ${ppid} ${Array.from({ length: 17 }, () => 0).join(' ')} ${startTicks} 0 0\n`

describe('procfs', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'erf-proc-'))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function add(pid: number, ppid: number, args: string[], { name = 'x', startTicks = 100 } = {}): string {
    const dir = join(root, String(pid))
    mkdirSync(dir)
    writeFileSync(join(dir, 'stat'), stat(pid, name, ppid, startTicks))
    writeFileSync(join(dir, 'cmdline'), args.map((arg) => `${arg}\0`).join(''))
    return dir
  }

  it('reads pid, parent, arguments and start time', async () => {
    add(10, 1, ['/usr/bin/node', 'a b.js'], { startTicks: 4242 })
    expect(await readProcTable(root)).toEqual([
      { pid: 10, ppid: 1, args: ['/usr/bin/node', 'a b.js'], startTicks: 4242 }
    ])
  })

  // Regression: splitting on spaces reads the wrong parent for a name such as "tmux: server" or "a) b".
  it('reads the parent of a program whose name holds spaces and brackets', async () => {
    add(10, 7, ['x'], { name: 'a) S 99 (b' })
    expect((await readProcTable(root))[0].ppid).toBe(7)
  })

  it('leaves out a process that ends while it is read, and everything that is not a process', async () => {
    add(10, 1, ['x'])
    mkdirSync(join(root, '11'))
    mkdirSync(join(root, 'sys'))
    expect((await readProcTable(root)).map((row) => row.pid)).toEqual([10])
  })

  it('rejects when the process table cannot be read at all', async () => {
    await expect(readProcTable(join(root, 'missing'))).rejects.toThrow()
  })

  it('reads the boot time', async () => {
    writeFileSync(join(root, 'stat'), 'cpu 1 2 3\nbtime 1700000000\nprocesses 9\n')
    expect(await readBootTimeMs(root)).toBe(1_700_000_000_000)
  })

  it.skipIf(process.platform === 'win32')('reads the working folder, and nothing for one that was deleted', async () => {
    symlinkSync('/home/me/project', join(add(10, 1, ['x']), 'cwd'))
    symlinkSync('/home/me/old (deleted)', join(add(11, 1, ['x']), 'cwd'))
    expect(await procCwd(10, root)).toBe('/home/me/project')
    expect(await procCwd(11, root)).toBeUndefined()
    expect(await procCwd(12, root)).toBeUndefined()
  })

  it('finds every process below one, and survives a cycle', () => {
    const row = (pid: number, ppid: number) => ({ pid, ppid, args: [], startTicks: 0 })
    const rows = [row(2, 1), row(3, 2), row(4, 3), row(5, 9), row(1, 4)]
    expect(descendantsOf(rows, 1).map((r) => r.pid)).toEqual([2, 3, 4])
  })
})
