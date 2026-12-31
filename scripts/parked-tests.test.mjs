// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parkedFaults, parkedOn, patternOf } from '../e2e/fixtures/parkedTests.ts'

const entry = (over = {}) => ({ title: 'Tree (#1) opens', file: 'tree.e2e.ts:1', issue: '#1', since: '2027-01-01', until: '2027-01-15', ...over })

describe('the parked-test list', () => {
  it('is well formed, and holds only tests that exist', () => {
    const tests = JSON.parse(readFileSync(new URL('../e2e/parked-tests.json', import.meta.url), 'utf8'))
    expect(parkedFaults(tests)).toEqual([])
    for (const { file } of tests) expect(() => readFileSync(new URL(`../e2e/${file.split(':')[0]}`, import.meta.url))).not.toThrow()
  })

  it('refuses more than 14 days, an end before the start and an entry without an issue', () => {
    expect(parkedFaults([entry()])).toEqual([])
    expect(parkedFaults([entry({ until: '2027-01-16' })])[0]).toContain('15 days')
    expect(parkedFaults([entry({ until: '2027-01-01' })])).toHaveLength(1)
    expect(parkedFaults([entry({ issue: '' })])).toHaveLength(1)
    expect(parkedFaults([entry({ until: 'soon' })])).toHaveLength(1)
  })

  it('refuses a test with hostile pages', () => {
    for (const file of ['browser-hostile-pages.e2e.ts:9', 'browser-tab-isolation.e2e.ts:9', 'browser-hostile-terminal.e2e.ts:9', 'browser-local-files.e2e.ts:9']) {
      expect(parkedFaults([entry({ file })])[0]).toContain('never parked')
    }
  })

  it('lets a test block again on its end date', () => {
    expect(parkedOn([entry()], new Date('2027-01-14T23:59:00Z'))).toHaveLength(1)
    expect(parkedOn([entry()], new Date('2027-01-15T00:00:00Z'))).toHaveLength(0)
  })

  it('matches the parked test only, and nothing when the list is empty', () => {
    expect(patternOf([]).test('electron tree.e2e.ts Tree (#1) opens')).toBe(false)
    const pattern = patternOf([entry()])
    expect(pattern.test('electron tree.e2e.ts Tree (#1) opens')).toBe(true)
    expect(pattern.test('electron tree.e2e.ts Tree (#1) opens @os-focus')).toBe(true)
    expect(pattern.test('electron tree.e2e.ts Tree (#1) opens twice')).toBe(false)
    expect(pattern.test('electron other.e2e.ts Tree (#1) opens')).toBe(false)
    expect(patternOf([entry({ title: 'opens' })]).test('electron tree.e2e.ts Tree (#1) opens')).toBe(false)
  })
})
