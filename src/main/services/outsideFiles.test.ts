// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The grant rules of ADR 0015: a pair, one project generation, the real file only for a watch. */
import { beforeEach, describe, expect, it } from 'vitest'
import { OutsideFiles } from './outsideFiles'

describe('OutsideFiles', () => {
  let files: OutsideFiles
  beforeEach(() => {
    files = new OutsideFiles()
  })

  it('accepts the opened name and the real path, and no other name for the same file', () => {
    files.allow(1, '/home/a/link.md', '/data/real.md')
    expect(files.allows(1, '/home/a/link.md', '/data/real.md')).toBe(true)
    expect(files.allows(1, '/data/real.md', '/data/real.md')).toBe(true)
    expect(files.allows(1, '/proj/notes.md', '/data/real.md')).toBe(false)
  })

  it('refuses an opened name that leads somewhere else now, even to another opened file', () => {
    files.allow(1, '/home/a/link.md', '/data/real.md')
    files.allow(1, '/data/other.md', '/data/other.md')
    expect(files.allows(1, '/home/a/link.md', '/data/other.md')).toBe(false)
  })

  it('follows the newest answer for a name the user opened twice', () => {
    files.allow(1, '/home/a/link.md', '/data/old.md')
    files.allow(1, '/home/a/link.md', '/data/new.md')
    expect(files.allows(1, '/home/a/link.md', '/data/new.md')).toBe(true)
    expect(files.allows(1, '/home/a/link.md', '/data/old.md')).toBe(false)
  })

  it('names nothing and allows nothing in another generation, or without one', () => {
    files.allow(1, '/data/a.md', '/data/a.md')
    for (const generation of [0, 2, undefined]) {
      expect(files.isNamed(generation, '/data/a.md')).toBe(false)
      expect(files.allows(generation, '/data/a.md', '/data/a.md')).toBe(false)
    }
    expect(files.isNamed(1, '/data/a.md')).toBe(true)
  })

  it('starts empty for a newer project, and an answer from an older one adds nothing', () => {
    files.allow(1, '/data/a.md', '/data/a.md')
    files.allow(2, '/data/b.md', '/data/b.md')
    files.allow(1, '/data/late.md', '/data/late.md')
    expect(files.allows(2, '/data/a.md', '/data/a.md')).toBe(false)
    expect(files.allows(2, '/data/late.md', '/data/late.md')).toBe(false)
    expect(files.allows(2, '/data/b.md', '/data/b.md')).toBe(true)
  })

  it('lets a watch follow the real file only, not a link to it', () => {
    files.allow(1, '/home/a/link.md', '/data/real.md')
    expect(files.allowsWatch(1, '/data/real.md', '/data/real.md')).toBe(true)
    expect(files.allowsWatch(1, '/home/a/link.md', '/data/real.md')).toBe(false)
    expect(files.allowsWatch(2, '/data/real.md', '/data/real.md')).toBe(false)
  })
})
