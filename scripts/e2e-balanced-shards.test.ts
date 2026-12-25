// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Unit tests for e2e/reporters/balanced-shards.ts (vitest does not collect e2e/,
// so they live here). The real-suite check is `npx playwright test
// --project=electron --list --shard=i/n` for every i: each test in exactly one shard.
import type { Suite, TestCase } from '@playwright/test/reporter'
import { describe, expect, it, vi } from 'vitest'
import BalancedShardsReporter, { dealUnits, unitKeyOf } from '../e2e/reporters/balanced-shards'

type Mode = 'none' | 'parallel' | 'serial' | 'default'

function suite(type: Suite['type'], title: string, mode: Mode, parent?: Suite): Suite {
  return { type, title, parent, _parallelMode: mode } as unknown as Suite
}

function test(title: string, parent: Suite, expectedStatus: TestCase['expectedStatus'] = 'passed'): TestCase {
  return { title, parent, expectedStatus } as unknown as TestCase
}

const root = suite('root', '', 'none')
const parallelProject = suite('project', 'electron', 'parallel', root)
const plainProject = suite('project', 'timing', 'none', root)

const shardsOf = (units: ReturnType<typeof dealUnits>): number[][] =>
  units.map((unit) => unit.tests.map(() => unit.shard))

describe('unitKeyOf', () => {
  it('makes each test of a fully parallel file its own unit', () => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const one = test('one', file)
    expect(unitKeyOf(one)).toBe(one)
  })

  it.each(['serial', 'default'] as const)('keeps a %s block together, under its outermost such block', (mode) => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const outer = suite('describe', 'outer', mode, file)
    const inner = suite('describe', 'inner', 'serial', outer)
    expect(unitKeyOf(test('one', outer))).toBe(outer)
    expect(unitKeyOf(test('two', inner))).toBe(outer)
  })

  it('keeps a whole file together when nothing makes it parallel', () => {
    const file = suite('file', 'a.timing.e2e.ts', 'none', plainProject)
    const block = suite('describe', 'block', 'none', file)
    expect(unitKeyOf(test('one', file))).toBe(file)
    expect(unitKeyOf(test('two', block))).toBe(file)
  })

  it('splits a parallel block inside a non-parallel project by test', () => {
    const file = suite('file', 'a.timing.e2e.ts', 'none', plainProject)
    const block = suite('describe', 'block', 'parallel', file)
    const one = test('one', block)
    expect(unitKeyOf(one)).toBe(one)
  })

  it('fails loudly when Playwright no longer exposes the parallel mode', () => {
    const file = { type: 'file', title: 'a.e2e.ts', parent: parallelProject } as unknown as Suite
    expect(() => unitKeyOf(test('one', file))).toThrow(/unknown parallel mode undefined/)
  })
})

describe('dealUnits', () => {
  it('deals units out in turn', () => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const tests = Array.from({ length: 7 }, (_, i) => test(`t${i}`, file))
    expect(dealUnits(tests, 3).map((unit) => unit.shard)).toEqual([0, 1, 2, 0, 1, 2, 0])
  })

  it('puts every test of a serial block in the same shard and counts the block once', () => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const block = suite('describe', 'serial', 'serial', file)
    const tests = [test('a', file), test('b', block), test('c', block), test('d', file)]
    expect(shardsOf(dealUnits(tests, 2))).toEqual([[0], [1, 1], [0]])
  })

  it('deals skipped units on their own counter, so they do not shift runnable ones', () => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const tests = [test('a', file), test('s1', file, 'skipped'), test('b', file), test('s2', file, 'skipped')]
    expect(dealUnits(tests, 2).map((unit) => [unit.tests[0].title, unit.shard])).toEqual([
      ['a', 0],
      ['s1', 0],
      ['b', 1],
      ['s2', 1]
    ])
  })

  it('treats a unit with one runnable test as runnable', () => {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const block = suite('describe', 'serial', 'serial', file)
    const tests = [test('a', file), test('s', block, 'skipped'), test('r', block)]
    expect(shardsOf(dealUnits(tests, 2))).toEqual([[0], [1, 1]])
  })

  it('handles no tests and a single shard', () => {
    expect(dealUnits([], 4)).toEqual([])
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    expect(dealUnits([test('a', file), test('b', file)], 1).map((unit) => unit.shard)).toEqual([0, 0])
  })

  it.each([0, -1, 1.5, Number.NaN])('refuses a shard total of %s', (total) => {
    expect(() => dealUnits([], total)).toThrow(/positive integer/)
  })
})

describe('BalancedShardsReporter.preprocess', () => {
  function run(shard: { current: number; total: number } | null, exclude = vi.fn()) {
    const file = suite('file', 'a.e2e.ts', 'none', parallelProject)
    const tests = Array.from({ length: 5 }, (_, i) => test(`t${i}`, file))
    const projectSuite = { allTests: () => tests } as unknown as Suite
    const testRun = { skipSharding: vi.fn(), exclude }
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const promise = new BalancedShardsReporter().preprocess({
      config: { shard } as never,
      suite: { suites: [projectSuite] } as unknown as Suite,
      testRun: testRun as never
    })
    return { promise, tests, testRun, log }
  }

  it('does nothing without --shard', async () => {
    const { promise, testRun, log } = run(null)
    await promise
    expect(testRun.skipSharding).not.toHaveBeenCalled()
    expect(testRun.exclude).not.toHaveBeenCalled()
    log.mockRestore()
  })

  it('turns off the built-in split and excludes the tests of the other shards', async () => {
    const { promise, tests, testRun, log } = run({ current: 2, total: 2 })
    await promise
    expect(testRun.skipSharding).toHaveBeenCalledOnce()
    expect(testRun.exclude.mock.calls.map(([t]) => t)).toEqual([tests[0], tests[2], tests[4]])
    expect(log).toHaveBeenCalledWith('[balanced-shards] shard 2/2: 2 of 5 tests')
    log.mockRestore()
  })

  it('fails a sharded run that found no test, which Playwright would pass', async () => {
    const run = new BalancedShardsReporter().preprocess({
      config: { shard: { current: 1, total: 2 } } as never,
      suite: { suites: [{ allTests: () => [] }] } as unknown as Suite,
      testRun: { skipSharding: vi.fn(), exclude: vi.fn() } as never
    })
    await expect(run).rejects.toThrow(/no tests found/)
  })

  it('leaves a read-only dependency project whole', async () => {
    const exclude = vi.fn(() => {
      throw new Error('TestRun.exclude() cannot be called on a setup or teardown project test; these always run in full.')
    })
    const { promise, log } = run({ current: 1, total: 2 }, exclude)
    await promise
    expect(exclude).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('[balanced-shards] shard 1/2: 5 of 5 tests')
    log.mockRestore()
  })

  it('passes any other exclude error on', async () => {
    const exclude = vi.fn(() => {
      throw new Error('something else')
    })
    const { promise, log } = run({ current: 1, total: 2 }, exclude)
    await expect(promise).rejects.toThrow('something else')
    log.mockRestore()
  })
})
