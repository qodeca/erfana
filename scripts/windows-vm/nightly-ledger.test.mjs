// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NIGHTS_TO_PROMOTE, isGreen, main, makeEntry, parseArgs, parseCounts, readLedger, streak } from './nightly-ledger.mjs'

const SUMMARY = [
  'Running 1084 tests using 2 workers',
  '  x  12 [electron] › e2e\\a.e2e.ts:1:1 › a (3.0s)',
  '  2 failed',
  '    [electron] › e2e\\a.e2e.ts:1:1 › a',
  '    [electron] › e2e\\b.e2e.ts:1:1 › b',
  '  1 flaky',
  '    [electron] › e2e\\c.e2e.ts:1:1 › c',
  '  162 skipped',
  '  918 passed (1.0h)',
  'Reports: C:\\x\\.local\\e2e-windows-vm'
].join('\r\n')

const entry = (date, config, green, extra = {}) => ({ date, config, green, ...extra })

describe('parseCounts', () => {
  it('reads every count of the summary', () => {
    expect(parseCounts(SUMMARY)).toEqual({ passed: 918, failed: 2, flaky: 1, skipped: 162, didNotRun: 0, interrupted: 0, found: true })
  })

  it('reads "did not run" and "interrupted"', () => {
    expect(parseCounts('  3 interrupted\n  4 did not run\n  5 passed (2m)')).toMatchObject({ interrupted: 3, didNotRun: 4, passed: 5, found: true })
  })

  it('takes only the last summary block', () => {
    expect(parseCounts('  9 failed\n  1 passed (1m)\nretry\n  7 passed (1m)')).toMatchObject({ passed: 7, failed: 0 })
  })

  it('finds nothing in a log with no summary', () => {
    expect(parseCounts('npm ERR! something\n')).toMatchObject({ passed: 0, found: false })
  })

  it('ignores a count that is not indented as a summary line', () => {
    expect(parseCounts('3 passed\n    4 passed')).toMatchObject({ passed: 0, found: false })
  })
})

describe('isGreen and makeEntry', () => {
  const counts = { passed: 10, failed: 0, flaky: 0, skipped: 1, didNotRun: 0, interrupted: 0, found: true }

  it('is green only with exit 0, no failed, no flaky and a passed test', () => {
    expect(isGreen({ exitCode: 0, passed: 1, failed: 0, flaky: 0 })).toBe(true)
    expect(isGreen({ exitCode: 1, passed: 1, failed: 0, flaky: 0 })).toBe(false)
    expect(isGreen({ exitCode: 0, passed: 1, failed: 1, flaky: 0 })).toBe(false)
    expect(isGreen({ exitCode: 0, passed: 1, failed: 0, flaky: 1 })).toBe(false)
    expect(isGreen({ exitCode: 0, passed: 0, failed: 0, flaky: 0 })).toBe(false)
  })

  it('makes an entry without the found flag', () => {
    const e = makeEntry({ date: '2026-12-22', commit: '9e8f64e5', config: 'C1', counts, exitCode: 0, minutes: 61 })
    expect(e).toEqual({ date: '2026-12-22', commit: '9e8f64e5', config: 'C1', passed: 10, failed: 0, flaky: 0, skipped: 1, didNotRun: 0, interrupted: 0, exitCode: 0, minutes: 61, green: true })
  })

  it.each([
    [{ date: '22-12-2026' }, /date/],
    [{ commit: 'HEAD' }, /commit/],
    [{ config: 'webview' }, /config/]
  ])('refuses a bad field %o', (bad, msg) => {
    expect(() => makeEntry({ date: '2026-12-22', commit: '9e8f64e5', config: 'C1', counts, exitCode: 0, minutes: 1, ...bad })).toThrow(msg)
  })
})

describe('streak', () => {
  it('counts green nights back from the newest', () => {
    const entries = [
      entry('2026-12-20', 'C1', false), entry('2026-12-20', 'C2', true),
      entry('2026-12-21', 'C1', true), entry('2026-12-21', 'C2', true),
      entry('2026-12-22', 'C1', true), entry('2026-12-22', 'C2', true)
    ]
    expect(streak(entries)).toEqual({ nights: 2, newest: '2026-12-22' })
  })

  it('ends at a night with a set-up missing', () => {
    expect(streak([entry('2026-12-21', 'C1', true), entry('2026-12-21', 'C2', true), entry('2026-12-22', 'C1', true)]).nights).toBe(0)
  })

  it('lets a re-run on the same night replace the earlier entry', () => {
    expect(streak([entry('2026-12-22', 'C1', false), entry('2026-12-22', 'C1', true), entry('2026-12-22', 'C2', true)]).nights).toBe(1)
  })

  it('is 0 for an empty ledger', () => {
    expect(streak([])).toEqual({ nights: 0, newest: null })
  })

  it('needs ten nights to promote the lane', () => {
    expect(NIGHTS_TO_PROMOTE).toBe(10)
  })
})

describe('parseArgs', () => {
  it('reads the command and pairs', () => {
    expect(parseArgs(['status', '--ledger', 'l'])).toEqual({ cmd: 'status', opts: { ledger: 'l' } })
  })

  it('refuses a flag without a value', () => {
    expect(() => parseArgs(['status', '--ledger'])).toThrow(/bad argument/)
  })
})

describe('main', () => {
  let dir
  const out = []
  const err = []
  const io = { log: (s) => out.push(s), errLog: (s) => err.push(s) }
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'nightly-ledger-')); out.length = 0; err.length = 0 })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const record = (config, logText, exit = '0') => {
    const log = path.join(dir, `${config}.log`)
    writeFileSync(log, logText)
    return main(['record', '--ledger', path.join(dir, 'ledger.jsonl'), '--log', log, '--date', '2026-12-22', '--commit', '9e8f64e5', '--config', config, '--exit', exit, '--minutes', '60'], io)
  }

  it('records a green and a red set-up, then reports the streak', () => {
    expect(record('C1', '  5 passed (1m)')).toBe(0)
    expect(record('C2', SUMMARY, '1')).toBe(1)
    const lines = readLedger(readFileSync(path.join(dir, 'ledger.jsonl'), 'utf8'))
    expect(lines.map((l) => [l.config, l.green])).toEqual([['C1', true], ['C2', false]])
    expect(out[1]).toContain('NOT green')
    expect(main(['status', '--ledger', path.join(dir, 'ledger.jsonl')], io)).toBe(0)
    expect(out[2]).toBe('green nights in a row: 0 of 10 (newest night 2026-12-22; set-ups C1, C2)')
  })

  it('records a missing log as not green', () => {
    expect(main(['record', '--ledger', path.join(dir, 'l.jsonl'), '--log', path.join(dir, 'none.log'), '--date', '2026-12-22', '--commit', '9e8f64e5', '--config', 'C1', '--exit', '0', '--minutes', '1'], io)).toBe(1)
  })

  it('reports a ledger that does not exist yet as 0 nights', () => {
    expect(main(['status', '--ledger', path.join(dir, 'none.jsonl'), '--configs', 'C1'], io)).toBe(0)
    expect(out[0]).toContain('0 of 10 (newest night none; set-ups C1)')
  })

  it.each([
    [[], /--ledger/],
    [['record', '--ledger', 'l'], /--log/],
    [['nope', '--ledger', 'l'], /unknown command/],
    [['status', '--ledger'], /bad argument/]
  ])('exits 2 on bad arguments %j', (argv, msg) => {
    expect(main(argv, io)).toBe(2)
    expect(err.join('\n')).toMatch(msg)
  })

  it('exits 2 on a bad field', () => {
    expect(record('webview', '  1 passed (1m)')).toBe(2)
  })
})
