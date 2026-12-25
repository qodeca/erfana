// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { homedir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { expandHome } from './expandHome'

describe('expandHome', () => {
  it('puts ~/ below the home folder', () => {
    expect(expandHome('~/.claude/CLAUDE.md')).toBe(join(homedir(), '.claude/CLAUDE.md'))
  })

  it.each(['/t/a.md', '~other/a.md', '~', 'a/~/b.md', '/t/~/a.md'])('leaves %s alone', (path) => {
    expect(expandHome(path)).toBe(path)
  })
})
