// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { scanArgs } from './secret-scan.mjs'

describe('the scope of the secret scan', () => {
  it('is only the commits a branch adds with --own', () => {
    const args = scanArgs('--own', '/repo', ['origin/develop', 'origin/main'], 'abc')
    expect(args.gitleaks).toContain('--log-opts=HEAD --not origin/develop origin/main')
    expect(args.trufflehog.slice(-4)).toEqual(['--since-commit', 'abc', '--branch', 'HEAD'])
  })

  it('is everything with --all, and also when the start of the branch is not known', () => {
    for (const args of [scanArgs('--all', '/repo', ['origin/develop'], 'abc'), scanArgs('--own', '/repo', [], null), scanArgs('--own', '/repo', ['origin/develop'], null)]) {
      expect(args.gitleaks).toContain('--log-opts=--all')
      expect(args.trufflehog.join(' ')).not.toContain('--since-commit')
    }
  })

  it('fails on a find with both tools', () => {
    expect(scanArgs('--all', '/repo').trufflehog).toContain('--fail')
    expect(scanArgs('--all', '/repo').gitleaks.join(' ')).not.toContain('--exit-code')
  })
})
