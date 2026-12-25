// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FOCUS_WORKERS, FREE_WORKERS, MIN_HOST, canRunTwo, dealtProblem, passesFor, splitByFocus, takeLock } from './e2e-macos-vms.mjs'

const files = [
  { name: 'browser-keys.e2e.ts', text: "test.use({ needsOsFocus: true })" },
  { name: 'keys.e2e.ts', text: "test('types', { tag: '@os-focus' }, () => {})" },
  { name: 'sub/tree.e2e.ts', text: "test('opens', () => {})" },
]

describe('the two-VM e2e run', () => {
  it('puts every spec file in exactly one pass, the focus tests in the second', () => {
    const { free, focus } = splitByFocus(files)
    expect(focus).toEqual(['browser-keys.e2e.ts', 'keys.e2e.ts'])
    expect(free).toEqual(['sub/tree.e2e.ts'])
  })

  it('gives each VM both passes, its own shard and the workers of each pass', () => {
    const [free, focus] = passesFor(2, 2, splitByFocus(files))
    expect(free).toEqual(['--shard=2/2', `--workers=${FREE_WORKERS}`, 'e2e/sub/tree\\.e2e\\.ts$'])
    expect(focus.slice(0, 2)).toEqual(['--shard=2/2', `--workers=${FOCUS_WORKERS}`])
  })

  it('names a file so that Playwright picks no other file whose name ends the same', () => {
    const focus = passesFor(1, 2, splitByFocus(files))[1]
    const picked = (arg) => files.filter(({ name }) => new RegExp(arg).test(`/x/e2e/${name}`)).map(({ name }) => name)
    expect(focus.slice(2).flatMap(picked)).toEqual(['browser-keys.e2e.ts', 'keys.e2e.ts'])
  })

  it('keeps a file name with special characters or a space as one argument that matches only that file', () => {
    const [arg, ...others] = passesFor(1, 2, { free: ['editor[2] (a+b).e2e.ts'], focus: [] })[0].slice(2)
    expect(others).toEqual([])
    expect(arg).not.toMatch(/\s/)
    expect(new RegExp(arg).test('/x/e2e/editor[2] (a+b).e2e.ts')).toBe(true)
    expect(new RegExp(arg).test('/x/e2e/editor2 (a+b).e2e.ts')).toBe(false)
  })

  it('empties no folder but its own report folders', () => {
    // The pattern is read, never tried on the script: a broken guard would delete the folder.
    const script = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'e2e-macos-vm.sh'), 'utf8')
    const [, pattern] = /if ! \[\[ "\$REPORT_DIR" =~ (\S+) \]\]; then\n.*\n {2}exit 2/.exec(script)
    const allowed = (dir) => new RegExp(pattern).test(dir)
    expect(['.local/e2e-macos-vm', '.local/e2e-macos-vm/1', '.local/e2e-macos-vm/timing'].every(allowed)).toBe(true)
    expect(['', '.', '..', '.local', '.local/e2e-macos-vm/..', '.local/e2e-macos-vm/../..', '/Users'].some(allowed)).toBe(false)
  })

  it('waits for a VM lock whose owner lives, takes over one whose owner is gone, and frees only its own', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'erfana-vm-lock-'))
    const lock = path.join(dir, 'lock')
    const ownedBy = (pid) => {
      mkdirSync(lock, { recursive: true })
      writeFileSync(path.join(lock, 'pid'), `${pid}\n`)
    }
    try {
      ownedBy(process.pid)
      let taken = false
      const waiting = takeLock(lock, { pid: 1, wait: 5 }).then((release) => {
        taken = true
        return release
      })
      await sleep(100)
      expect(taken).toBe(false)
      ownedBy(2 ** 30) // above every pid macOS and Linux give out
      const release = await waiting
      expect(readFileSync(path.join(lock, 'pid'), 'utf8')).toBe('1\n')
      ownedBy(process.pid)
      release()
      expect(existsSync(lock)).toBe(true)
      ownedBy(1)
      release()
      expect(existsSync(lock)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('needs a Mac with room for two VMs', () => {
    expect(canRunTwo(MIN_HOST)).toBe(true)
    expect(canRunTwo({ ...MIN_HOST, cpus: MIN_HOST.cpus - 1 })).toBe(false)
    expect(canRunTwo({ ...MIN_HOST, memoryMb: MIN_HOST.memoryMb - 1 })).toBe(false)
  })

  it('fails a run whose VMs did not run every test, whatever their exit codes', () => {
    const vm = (shard, ...passes) => passes.map(([kept, total]) => `[balanced-shards] shard ${shard}/2: ${kept} of ${total} tests`)
    expect(dealtProblem([vm(1, [6, 11], [4, 8]), vm(2, [5, 11], [4, 8])])).toBeNull()
    expect(dealtProblem([vm(1, [0, 0], [0, 0]), vm(2, [0, 0], [0, 0])])).toBe('pass 1 found no tests')
    expect(dealtProblem([vm(1, [6, 11], [4, 8]), vm(2, [5, 11], [3, 8])])).toBe('pass 2 ran 7 of 8 tests')
    expect(dealtProblem([vm(1, [6, 11], [4, 8]), vm(2, [5, 11])])).toBe('a VM did not report the tests of every pass')
  })
})
