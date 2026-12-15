// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { EXIT, STATUS, exitCode, formatReport, result } from './result.mjs'

const item = { id: 9, title: 'Thing' }
const r = (status) => result(item, status, 's')

describe('result', () => {
  it('drops empty evidence lines and rejects unknown statuses', () => {
    expect(result(item, STATUS.PASS, 'ok', ['a', null, '', 'b'])).toEqual({ id: 9, title: 'Thing', status: 'pass', summary: 'ok', evidence: ['a', 'b'] })
    expect(() => result(item, 'green', 'x')).toThrow(/unknown status/)
  })
})

describe('exitCode', () => {
  it('is 0 only when everything passed or was dropped', () => {
    expect(exitCode([r('pass'), r('dropped')])).toBe(EXIT.OK)
  })
  it('is 1 when anything failed or errored', () => {
    expect(exitCode([r('pass'), r('fail')])).toBe(EXIT.FAILED)
    expect(exitCode([r('not-ready'), r('error')])).toBe(EXIT.FAILED)
    expect(exitCode([r('error')], { dryRun: true })).toBe(EXIT.FAILED)
  })
  it('is 3 when nothing failed but something is not proven', () => {
    expect(exitCode([r('pass'), r('not-ready')])).toBe(EXIT.UNPROVEN)
    expect(exitCode([r('inconclusive')])).toBe(EXIT.UNPROVEN)
  })
  it('is 0 for a dry run without failures', () => {
    expect(exitCode([r('planned'), r('not-ready')], { dryRun: true })).toBe(EXIT.OK)
  })
})

describe('formatReport', () => {
  it('prints one block per item and a summary', () => {
    const text = formatReport([result(item, STATUS.PASS, 'held', ['e1']), r('not-ready')], { repo: 'o/r' })
    expect(text).toContain('[PASS] 9. Thing\n    held\n    - e1')
    expect(text).toContain('[NOT-READY] 9. Thing')
    expect(text).toMatch(/Summary: 1 pass, 1 not-ready$/)
    expect(text).not.toContain('DRY RUN')
  })
  it('marks a dry run and handles no items', () => {
    const text = formatReport([], { dryRun: true })
    expect(text).toContain('DRY RUN')
    expect(text).toMatch(/Summary: no items$/)
  })
})
