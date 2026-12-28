// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * GlobalSettingsService Tests
 *
 * @see Issue #50 - global settings service
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { GlobalSettingsService } from './GlobalSettingsService'
import { ErrorCode } from '../../shared/errors'

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  mkdir: vi.fn(),
  access: vi.fn(),
  copyFile: vi.fn(),
  constants: { R_OK: 4 }
}))

// Persistence goes through atomicWriteJSON (temp file + rename, covered in
// atomicWrite*.test.ts). Here it is routed to the mocked writeFile so these
// tests keep asserting on what is written and when.
vi.mock('../utils/atomicWrite', () => ({
  atomicWriteJSON: async (path: string, content: unknown, space?: number) => {
    const fs = await import('fs/promises')
    await fs.writeFile(path, JSON.stringify(content, null, space), 'utf-8')
  }
}))

// Mock os.homedir
vi.mock('os', () => ({
  homedir: vi.fn(() => '/mock-home')
}))

// Mock LoggingService
vi.mock('./LoggingService', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn()
  }
}))

import { readFile, writeFile, mkdir, access, copyFile } from 'fs/promises'
import { logger } from './LoggingService'

describe('GlobalSettingsService', () => {
  let service: GlobalSettingsService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new GlobalSettingsService()
  })

  describe('constructor', () => {
    it('sets settings path to ~/.erfana/settings.json', () => {
      expect(service.getSettingsPath()).toBe('/mock-home/.erfana/settings.json')
    })

    it('initializes with default settings', () => {
      const settings = service.getSettings()
      expect(settings.logging.level).toBe('info')
    })
  })

  describe('initialize()', () => {
    it('creates ~/.erfana/ directory if missing', async () => {
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(mkdir).mockResolvedValue(undefined)

      await service.initialize()

      expect(mkdir).toHaveBeenCalledWith('/mock-home/.erfana', { recursive: true })
    })

    it('loads existing valid settings file', async () => {
      const settingsContent = JSON.stringify({
        logging: { level: 'debug' }
      })

      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(settingsContent)

      await service.initialize()

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('debug')
    })

    it('uses defaults when file is missing', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.initialize()

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('info')
    })

    it('creates initial settings file when missing', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.initialize()

      expect(writeFile).toHaveBeenCalledWith(
        '/mock-home/.erfana/settings.json',
        expect.stringContaining('"logging"'),
        'utf-8'
      )
    })

    it('recovers from JSON parse errors (backup + reset)', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue('{ invalid json }')
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.initialize()

      expect(copyFile).toHaveBeenCalledWith(
        '/mock-home/.erfana/settings.json',
        '/mock-home/.erfana/settings.json.bak'
      )
      expect(logger.warn).toHaveBeenCalledWith(
        'Global settings file corrupted',
        expect.objectContaining({
          reason: 'Invalid JSON',
          action: 'reset to defaults'
        })
      )

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('info')
    })

    /** `initialize()` with a settings file of this text on disk */
    async function initializeWith(content: string): Promise<void> {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(content)
      vi.mocked(writeFile).mockResolvedValue(undefined)
      await service.initialize()
    }

    it.each(['{ broken', '{"logging":{"level":"invalid-level"}}'])(
      'keeps a notice for the user about a damaged file (%s), and gives it once (DT-049)',
      async (content) => {
        vi.mocked(copyFile).mockResolvedValue(undefined)
        await initializeWith(content)
        expect(service.takeResetNotice()).toBe(
          'Your settings file was damaged, so all settings are back to their defaults. ' +
            'The old file is kept as settings.json.bak in the .erfana folder in your home folder.'
        )
        expect(service.takeResetNotice()).toBeNull()
      }
    )

    it('does not promise a copy of the damaged file when none could be made', async () => {
      vi.mocked(copyFile).mockRejectedValue(new Error('ENOSPC'))
      await initializeWith('{ broken')
      const notice = service.takeResetNotice()
      expect(notice).toContain('The old file could not be kept.')
      expect(notice).not.toContain('settings.json.bak')
    })

    it('has no notice after a healthy load', async () => {
      await initializeWith('{"logging":{"level":"debug"}}')
      expect(service.takeResetNotice()).toBeNull()
    })

    it('recovers from Zod validation errors', async () => {
      const invalidSettings = JSON.stringify({
        logging: { level: 'invalid-level' }
      })

      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(invalidSettings)
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.initialize()

      expect(copyFile).toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalledWith(
        'Global settings file corrupted',
        expect.objectContaining({
          reason: 'Validation failed',
          action: 'reset to defaults'
        })
      )

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('info')
    })

    // Issue #211 (design D7): a bad `files` block must not trip the
    // corruption handler, which replaces every setting and writes a backup.
    it('keeps other values and makes no backup when files is malformed', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({
        logging: { level: 'debug' },
        editor: { preserveLineBreaks: true },
        files: 42
      }))

      await service.initialize()

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('debug')
      expect(settings.editor.preserveLineBreaks).toBe(true)
      expect(settings.files).toEqual({ exclude: [] })
      expect(copyFile).not.toHaveBeenCalled()
      expect(writeFile).not.toHaveBeenCalled()
      expect(logger.warn).not.toHaveBeenCalledWith('Global settings file corrupted', expect.anything())
    })

    it('loads a valid files.exclude list', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({
        files: { exclude: ['tmp', 3] }
      }))

      await service.initialize()

      expect(service.getSetting('files')).toEqual({ exclude: ['tmp', ''] })
      expect(copyFile).not.toHaveBeenCalled()
    })

    it('writes the files default into a new settings file', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.initialize()

      const written = JSON.parse(vi.mocked(writeFile).mock.calls[0][1] as string)
      expect(written.files).toEqual({ exclude: [] })
    })

    it('throws AppError when directory creation fails', async () => {
      const mkdirError = new Error('Permission denied')
      vi.mocked(mkdir).mockRejectedValue(mkdirError)

      await expect(service.initialize()).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_DIR_CREATE_FAILED,
        message: expect.stringContaining('Permission denied')
      })
    })
  })

  describe('save after a failed load', () => {
    const SETTINGS = '/mock-home/.erfana/settings.json'

    async function failToLoad(): Promise<void> {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockRejectedValue(new Error('EIO: i/o error'))
      await expect(service.initialize()).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_READ_FAILED
      })
      vi.mocked(copyFile).mockReset()
      vi.mocked(writeFile).mockReset()
    }

    it('backs the real file up before the first save overwrites it', async () => {
      await failToLoad()
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.setSetting('logging', { level: 'debug' })

      expect(copyFile).toHaveBeenCalledWith(SETTINGS, expect.stringMatching(/settings\.json\.bak-\d{4}-/))
      expect(vi.mocked(copyFile).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(writeFile).mock.invocationCallOrder[0]
      )
    })

    it('backs up only once', async () => {
      await failToLoad()
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.setSetting('logging', { level: 'debug' })
      await service.setSetting('logging', { level: 'info' })

      expect(copyFile).toHaveBeenCalledTimes(1)
    })

    it('refuses to save when the backup cannot be made', async () => {
      await failToLoad()
      vi.mocked(copyFile).mockRejectedValue(new Error('EACCES'))

      await expect(service.setSetting('logging', { level: 'debug' })).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_WRITE_FAILED
      })
      expect(writeFile).not.toHaveBeenCalled()
    })

    it('makes no extra backup after a normal load', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)
      await service.initialize()
      vi.mocked(copyFile).mockReset()

      await service.setSetting('logging', { level: 'debug' })

      expect(copyFile).not.toHaveBeenCalled()
    })
  })

  describe('getSettings()', () => {
    it('returns current settings synchronously', () => {
      const settings = service.getSettings()
      expect(settings).toBeDefined()
      expect(settings.logging).toBeDefined()
    })

    it('returns cached settings after initialization', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({ logging: { level: 'warn' } }))

      await service.initialize()

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('warn')
    })
  })

  describe('getSetting()', () => {
    it('returns logging config', () => {
      const logging = service.getSetting('logging')
      expect(logging).toBeDefined()
      expect(logging.level).toBe('info')
    })

    it('returns $schema when present', async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({ $schema: 'test-schema' })
      )

      await service.initialize()

      const schema = service.getSetting('$schema')
      expect(schema).toBe('test-schema')
    })
  })

  describe('flush() (#694)', () => {
    it('waits for a save that is still being written, and for the ones queued behind it', async () => {
      let finishWrite: () => void = () => undefined
      vi.mocked(writeFile).mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve }))
      vi.mocked(writeFile).mockResolvedValue(undefined)
      const first = service.setSetting('logging', { level: 'warn' })
      const second = service.setSetting('logging', { level: 'error' })
      let flushed = false
      const flush = service.flush().then(() => { flushed = true })

      await new Promise((resolve) => setImmediate(resolve))
      expect(flushed).toBe(false)

      finishWrite()
      await flush
      expect(writeFile).toHaveBeenCalledTimes(2)
      await Promise.all([first, second])
    })

    it('resolves when the pending save fails: the save reports its own error', async () => {
      vi.mocked(writeFile).mockRejectedValueOnce(new Error('EPERM'))
      const save = service.setSetting('logging', { level: 'warn' })
      const refused = expect(save).rejects.toMatchObject({ code: ErrorCode.GLOBAL_SETTINGS_WRITE_FAILED })
      await expect(service.flush()).resolves.toBeUndefined()
      await refused
    })
  })

  describe('setSetting()', () => {
    beforeEach(async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)
      await service.initialize()
      vi.clearAllMocks() // Clear init calls
    })

    it('L6 refuses a comment identity with a control or invisible character, with a message naming the field', async () => {
      const bidi = `Ada${String.fromCodePoint(0x202e)}x`
      await expect(
        service.setSetting('comments', { authorName: bidi, identityNoticeSeen: true })
      ).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_VALIDATION_FAILED,
        message: expect.stringContaining('comments.authorName: The name contains a control or invisible character.')
      })
      await expect(
        service.setSetting('comments', { authorName: 'Ada', authorEmail: `ada${String.fromCodePoint(0x200b)}@example.com`, identityNoticeSeen: true })
      ).rejects.toMatchObject({ message: expect.stringContaining('comments.authorEmail') })
      expect(writeFile).not.toHaveBeenCalled()

      await service.setSetting('comments', { authorName: 'Ada Lovelace', authorEmail: 'ada@example.com', identityNoticeSeen: true })
      expect(service.getSetting('comments')).toEqual({ authorName: 'Ada Lovelace', authorEmail: 'ada@example.com', identityNoticeSeen: true })
    })

    it('validates value against schema', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await expect(
        service.setSetting('logging', { level: 'invalid-level' } as any)
      ).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_VALIDATION_FAILED
      })

      expect(writeFile).not.toHaveBeenCalled()
    })

    it('persists to disk', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.setSetting('logging', { level: 'debug' })

      expect(writeFile).toHaveBeenCalledWith(
        '/mock-home/.erfana/settings.json',
        expect.stringContaining('"debug"'),
        'utf-8'
      )
    })

    it('updates in-memory settings', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.setSetting('logging', { level: 'error' })

      const settings = service.getSettings()
      expect(settings.logging.level).toBe('error')
    })

    it('notifies listeners', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      const listener = vi.fn()
      service.onSettingsChanged(listener)

      await service.setSetting('logging', { level: 'warn' })

      expect(listener).toHaveBeenCalledWith({
        settings: expect.objectContaining({ logging: { level: 'warn' } }),
        changedKey: 'logging',
        previousValue: { level: 'info' }
      })
    })

    it('skips $schema updates (metadata only)', async () => {
      await service.setSetting('$schema', 'new-schema')

      expect(writeFile).not.toHaveBeenCalled()
    })

    it('rejects invalid values with AppError', async () => {
      // 'verbose' is not a valid level (valid: trace, debug, info, warn, error, fatal)
      await expect(
        service.setSetting('logging', { level: 'verbose' } as any)
      ).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_VALIDATION_FAILED,
        message: expect.stringContaining('Invalid settings value')
      })
    })

    it('includes validation details in error message', async () => {
      try {
        await service.setSetting('logging', { level: 'bad' } as any)
        expect.fail('Should have thrown')
      } catch (error: any) {
        expect(error.message).toContain('logging.level')
      }
    })

    it('throws AppError on write failure', async () => {
      const writeError = new Error('Disk full')
      vi.mocked(writeFile).mockRejectedValue(writeError)

      await expect(
        service.setSetting('logging', { level: 'debug' })
      ).rejects.toMatchObject({
        code: ErrorCode.GLOBAL_SETTINGS_WRITE_FAILED,
        message: expect.stringContaining('Disk full')
      })
    })
  })

  describe('resetSettings()', () => {
    beforeEach(async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({ logging: { level: 'debug' } }))
      vi.mocked(writeFile).mockResolvedValue(undefined)
      await service.initialize()
      vi.clearAllMocks()
    })

    it('backs up current file', async () => {
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.resetSettings()

      expect(copyFile).toHaveBeenCalledWith(
        '/mock-home/.erfana/settings.json',
        '/mock-home/.erfana/settings.json.bak'
      )
    })

    it('writes defaults', async () => {
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await service.resetSettings()

      expect(writeFile).toHaveBeenCalledWith(
        '/mock-home/.erfana/settings.json',
        expect.stringContaining('"level": "info"'),
        'utf-8'
      )
    })

    it('updates in-memory settings to defaults', async () => {
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      // Service was initialized with debug level
      expect(service.getSettings().logging.level).toBe('debug')

      await service.resetSettings()

      expect(service.getSettings().logging.level).toBe('info')
    })

    it('notifies listeners', async () => {
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(copyFile).mockResolvedValue(undefined)
      vi.mocked(writeFile).mockResolvedValue(undefined)

      const listener = vi.fn()
      service.onSettingsChanged(listener)

      const previousSettings = service.getSettings()
      await service.resetSettings()

      expect(listener).toHaveBeenCalledWith({
        settings: expect.objectContaining({ logging: { level: 'info' } }),
        changedKey: 'reset',
        previousValue: previousSettings
      })
    })

    it('continues if backup fails (best-effort)', async () => {
      vi.mocked(access).mockResolvedValue(undefined)
      vi.mocked(copyFile).mockRejectedValue(new Error('Backup failed'))
      vi.mocked(writeFile).mockResolvedValue(undefined)

      await expect(service.resetSettings()).resolves.toBeUndefined()

      expect(logger.warn).toHaveBeenCalledWith(
        'Failed to backup settings',
        expect.objectContaining({ error: 'Backup failed' })
      )
      expect(writeFile).toHaveBeenCalled() // Should still write defaults
    })
  })

  describe('onSettingsChanged()', () => {
    beforeEach(async () => {
      vi.mocked(mkdir).mockResolvedValue(undefined)
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
      vi.mocked(writeFile).mockResolvedValue(undefined)
      await service.initialize()
      vi.clearAllMocks()
    })

    it('returns working unsubscribe function', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      const listener = vi.fn()
      const unsubscribe = service.onSettingsChanged(listener)

      await service.setSetting('logging', { level: 'debug' })
      expect(listener).toHaveBeenCalledTimes(1)

      unsubscribe()

      await service.setSetting('logging', { level: 'warn' })
      expect(listener).toHaveBeenCalledTimes(1) // Not called again
    })

    it('notifies multiple listeners', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      const listener1 = vi.fn()
      const listener2 = vi.fn()

      service.onSettingsChanged(listener1)
      service.onSettingsChanged(listener2)

      await service.setSetting('logging', { level: 'error' })

      expect(listener1).toHaveBeenCalledTimes(1)
      expect(listener2).toHaveBeenCalledTimes(1)
    })

    it('catches and logs errors in listeners', async () => {
      vi.mocked(writeFile).mockResolvedValue(undefined)

      const throwingListener = vi.fn(() => {
        throw new Error('Listener error')
      })
      const normalListener = vi.fn()

      service.onSettingsChanged(throwingListener)
      service.onSettingsChanged(normalListener)

      await service.setSetting('logging', { level: 'debug' })

      expect(logger.error).toHaveBeenCalledWith(
        'Error in settings change listener',
        expect.any(Error)
      )
      expect(normalListener).toHaveBeenCalled() // Should still be called
    })
  })
})
