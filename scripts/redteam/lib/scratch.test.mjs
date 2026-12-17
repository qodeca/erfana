// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isSafeName, makeScratch } from './scratch.mjs'

describe('scratch folder', () => {
  it('writes, measures, fingerprints and removes its own folder', () => {
    const s = makeScratch()
    try {
      s.write('a.txt', 'abc')
      expect(s.size('a.txt')).toBe(3)
      expect(s.sha256('a.txt')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    } finally {
      s.remove()
    }
    expect(existsSync(s.dir)).toBe(false)
  })

  it('refuses names that could leave the folder or act as a pattern', () => {
    const s = makeScratch()
    try {
      for (const bad of ['../x', 'a/b', 'a\\b', '..', '.', '*.dmg', 'a b', '']) {
        expect(isSafeName(bad)).toBe(false)
        expect(() => s.path(bad)).toThrow(/unsafe file name/)
      }
      expect(isSafeName('Erfana-0.24.1-arm64.dmg.blockmap')).toBe(true)
    } finally {
      s.remove()
    }
  })
})
