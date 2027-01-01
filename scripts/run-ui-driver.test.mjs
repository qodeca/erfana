// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { driverPath, driverEnv, PINNED_VERSION, versionProblem } from './run-ui-driver.mjs'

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

describe('driverEnv', () => {
  it('turns the usage events of the driver off, also when the computer turned them on, and keeps the rest', () => {
    expect(driverEnv({ Path: 'x', HOME: '/me', CUA_DRIVER_RS_TELEMETRY_ENABLED: 'true' })).toEqual({ Path: 'x', HOME: '/me', CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false', DO_NOT_TRACK: '1' })
  })

  it.each([
    ['Windows', ['SystemRoot', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SESSIONNAME']],
    ['macOS', ['HOME', 'TMPDIR', 'USER']],
    ['Linux', ['HOME', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'DBUS_SESSION_BUS_ADDRESS', 'AT_SPI_BUS_ADDRESS', 'SWAYSOCK']]
  ])('gives the driver what it needs on %s', (_, names) => {
    expect(Object.keys(driverEnv(Object.fromEntries(names.map((n) => [n, 'x']))))).toEqual(expect.arrayContaining(names))
  })

  it('keeps the keys and tokens of the person back', () => {
    expect(Object.keys(driverEnv({ GH_TOKEN: 't', LC_GITHUB_TOKEN: 't', CUA_API_KEY: 'c', OPENAI_API_KEY: 'k', AWS_SECRET_ACCESS_KEY: 's' }))).toEqual(['CUA_DRIVER_RS_TELEMETRY_ENABLED', 'DO_NOT_TRACK'])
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
