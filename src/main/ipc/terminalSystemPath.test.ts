// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The one table for `file:validatePath` and `file:useFromTerminal`. */
import { posix, win32 } from 'path'
import { describe, expect, it } from 'vitest'
import { isSystemPath } from '../utils/systemPathBlock'
import { isSystemPathForTerminal } from './terminalSystemPath'

const linux = { path: posix, platform: 'linux' as const }
const windows = { path: win32, platform: 'win32' as const }
const home = { root: '/home/x/app', realRoot: '/home/x/app', caseSensitive: true }
/** A project in a folder of the system, opened through a link. */
const build = { root: '/home/x/link', realRoot: '/run/build/app', caseSensitive: true }
/** An ordinary project, opened by a name in a folder of the system. */
const linked = { root: '/run/link', realRoot: '/home/x/app', caseSensitive: true }

describe('isSystemPathForTerminal', () => {
  it.each([
    // [what, requested, real, project, refused]
    ['an ordinary file', '/home/x/a.md', '/home/x/a.md', home, false],
    ['a system file', '/etc/hosts', '/etc/hosts', home, true],
    ['a system file, no project', '/etc/hosts', '/etc/hosts', null, true],
    ['a system name that does not resolve', '/etc/gone', null, home, true],
    ['an ordinary name that does not resolve', '/home/x/gone', null, home, false],
    ['a link outside the project into a system folder', '/home/x/l', '/etc/hosts', home, true],
    ['a system name that leads to an ordinary place', '/etc/l', '/home/x/a.md', home, true],
    ['a project link into a system folder', '/home/x/app/l', '/etc/hosts', home, true],
    ['a file of a project in a system folder', '/run/build/app/a.md', '/run/build/app/a.md', build, false],
    ['the same by the name the project was opened with', '/home/x/link/a.md', '/run/build/app/a.md', build, false],
    ['a missing file of that project', '/run/build/app/gone.md', null, build, false],
    ['a link of that project to an ordinary place', '/run/build/app/l', '/home/x/notes.md', build, false],
    ['a link of that project into another system folder', '/run/build/app/l', '/etc/hosts', build, true],
    ['a missing file of a project opened by a system name', '/run/link/gone.md', null, linked, false],
    ['its neighbour', '/run/build/app-evil/a.md', '/run/build/app-evil/a.md', build, true]
  ])('%s', (_what, requested, real, project, refused) => {
    const isBlocked = (spellings: readonly string[]): boolean => isSystemPath(spellings, 'linux', {})
    expect(isSystemPathForTerminal({ requested, real }, project, isBlocked, linux)).toBe(refused)
  })

  it.each([
    ['a link of a project in a system folder to an ordinary place', 'C:\\Boot\\App\\l', 'D:\\notes.md', false],
    ['the project in another letter case', 'c:\\boot\\app\\l', 'D:\\notes.md', false],
    ['its neighbour', 'C:\\Boot\\other', 'C:\\Boot\\other', true]
  ])('Windows: %s', (_what, requested, real, refused) => {
    const project = { root: 'C:\\Boot\\App', realRoot: 'C:\\Boot\\App', caseSensitive: false }
    const isBlocked = (spellings: readonly string[]): boolean => isSystemPath(spellings, 'win32', {})
    expect(isSystemPathForTerminal({ requested, real }, project, isBlocked, windows)).toBe(refused)
  })
})
