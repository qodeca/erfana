// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Linux's `/tmp` is shared by every user of the machine, so Erfana's pictures and recordings need a folder of their own. */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { privateTempDir } from './privateTempDir'
import { generateScreenshotPath } from '../services/screenshot/sharedHelpers'

vi.mock('electron', () => ({ screen: {} }))
vi.mock('../services/LoggingService', () => ({ logger: { warn: vi.fn() } }))

const mode = (path: string): number => statSync(path).mode & 0o777

describe('privateTempDir', () => {
  it.each(['darwin', 'win32'] as const)('is the plain temp folder on %s, which is already private', (platform) => {
    expect(privateTempDir(platform)).toBe(tmpdir())
  })

  describe.skipIf(process.platform !== 'linux')('on Linux', () => {
    let base: string
    const named = (): string => join(base, `erfana-${process.getuid?.()}`)

    beforeEach(() => {
      base = mkdtempSync(join(tmpdir(), 'erf-private-'))
      vi.stubEnv('TMPDIR', base)
    })
    afterEach(() => {
      vi.unstubAllEnvs()
      rmSync(base, { recursive: true, force: true })
    })

    // Regression: a screenshot straight in /tmp is readable by every user of the machine.
    it('is a folder only this user can open, and the same one each time', () => {
      expect(privateTempDir()).toBe(named())
      expect(mode(named())).toBe(0o700)
      expect(privateTempDir()).toBe(named())
    })

    it('holds the screenshots', () => {
      expect(dirname(generateScreenshotPath())).toBe(named())
    })

    it('does not use a folder that others can open', () => {
      mkdirSync(named())
      chmodSync(named(), 0o777)
      const dir = privateTempDir()
      expect(dir).not.toBe(named())
      expect(mode(dir)).toBe(0o700)
      expect(privateTempDir()).toBe(dir)
    })

    it('does not follow a link somebody put there', () => {
      const elsewhere = join(base, 'elsewhere')
      mkdirSync(elsewhere, { mode: 0o700 })
      symlinkSync(elsewhere, named())
      expect(privateTempDir()).not.toBe(named())
    })
  })
})
