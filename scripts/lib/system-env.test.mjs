// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAppEnv } from '../../e2e/fixtures/isolation.ts'
import { systemEnv } from './system-env.mjs'

afterEach(() => vi.unstubAllEnvs())

describe('the environment of a program under test', () => {
  it.each([
    ['the manual test', () => systemEnv(process.env)],
    ['the end-to-end tests', () => buildAppEnv()]
  ])('keeps the language of the system in %s, and no token in an LC_ name (catches: a secret in the terminal of the app)', (_, build) => {
    vi.stubEnv('LC_ALL', 'de_DE.UTF-8@euro')
    vi.stubEnv('LC_TIME', 'C')
    vi.stubEnv('LC_NAME', 'a1b2'.repeat(8))
    vi.stubEnv('LC_PAPER', `ghp_${'a'.repeat(36)}`)
    vi.stubEnv('LC_GITHUB_TOKEN', 't')
    expect(build()).toMatchObject({ LC_ALL: 'de_DE.UTF-8@euro', LC_TIME: 'C' })
    expect(build()).not.toHaveProperty('LC_GITHUB_TOKEN')
    expect(build()).not.toHaveProperty('LC_PAPER')
    expect(build()).not.toHaveProperty('LC_NAME')
  })
})
