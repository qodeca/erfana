// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { driverPath, PINNED_VERSION, versionProblem } from './run-ui-driver.mjs'

describe('driverPath', () => {
  // The places come from the Cua Driver installers, install.ps1 and _install-rust.sh.
  it.each([
    ['win32', 'C:\\Users\\a', 'C:\\Users\\a\\AppData\\Local\\Programs\\Cua\\cua-driver\\bin\\cua-driver.exe'],
    ['darwin', '/Users/a', '/Users/a/.local/bin/cua-driver'],
    ['linux', '/home/a', '/home/a/.local/bin/cua-driver'],
  ])('finds the program on %s', (platform, home, expected) => {
    expect(driverPath(platform, home)).toBe(expected)
  })
})

describe('versionProblem', () => {
  it('accepts the pinned version', () => {
    expect(versionProblem(`cua-driver ${PINNED_VERSION}\n`)).toBeNull()
  })

  it.each(['0.91.0', `${PINNED_VERSION}1`])('refuses version %s', (version) => {
    expect(versionProblem(`cua-driver ${version}\n`)).toContain(`but ${version} is installed`)
  })

  it('refuses output without a version', () => {
    expect(versionProblem('')).toContain('an unknown version')
  })

  it('says when the program is missing', () => {
    expect(versionProblem(null)).toContain('not found')
  })
})
