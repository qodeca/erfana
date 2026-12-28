// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * GlobalSettingsService
 *
 * Manages global application settings persisted to ~/.erfana/settings.json
 *
 * Features:
 * - Singleton pattern for consistent state
 * - Zod schema validation with defaults
 * - Corruption handling (backup + reset + notification)
 * - Reactive updates via IPC broadcast
 * - Thread-safe writes with async-mutex
 *
 * @see Issue #50 - global settings service
 */
import { readFile, mkdir, copyFile, access, constants } from 'fs/promises'
import { homedir } from 'os'
import { Mutex } from 'async-mutex'
import {
  GLOBAL_SETTINGS_WRITE_SCHEMAS,
  GlobalSettingsSchema,
  type GlobalSettings,
  type GlobalSettingsChanged,
  getDefaultGlobalSettings
} from '../../shared/ipc/global-settings-schema'
import { AppError, ErrorCode } from '../../shared/errors'
import { logger } from './LoggingService'
import { atomicWriteJSON } from '../utils/atomicWrite'

/** Global settings directory */
const SETTINGS_DIR = '.erfana'
/** Settings file name */
const SETTINGS_FILE = 'settings.json'
/** Backup file name (used when corruption detected) */
const BACKUP_FILE = 'settings.json.bak'

/** Validation issues as the lines of an error message; `prefix` names the setting a value was checked as. */
function issueLines(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>, prefix?: string): string {
  return issues
    .map(i => `  - ${[...(prefix === undefined ? [] : [prefix]), ...i.path.map(String)].join('.')}: ${i.message}`)
    .join('\n')
}

/**
 * Global settings service implementation
 */
export class GlobalSettingsService {
  private settings: GlobalSettings
  private readonly settingsPath: string
  private readonly backupPath: string
  private readonly writeMutex = new Mutex()
  /**
   * Set when initialize() failed for a reason other than "no settings file".
   * The settings file on disk may then hold real user settings that were never
   * loaded, so the next save backs it up first instead of overwriting it with
   * in-memory defaults.
   */
  private loadFailed = false
  /** What to tell the user about a damaged file; see {@link takeResetNotice}. */
  private resetNotice: string | null = null
  private readonly changeListeners: Set<(event: GlobalSettingsChanged) => void> = new Set()

  constructor() {
    const settingsDir = this.getSettingsDir()
    this.settingsPath = `${settingsDir}/${SETTINGS_FILE}`
    this.backupPath = `${settingsDir}/${BACKUP_FILE}`
    this.settings = getDefaultGlobalSettings()
  }

  /**
   * Initialize service - create directory and load settings
   */
  async initialize(): Promise<void> {
    try {
      await this.ensureSettingsDir()
      await this.loadSettings()
    } catch (error) {
      this.loadFailed = true
      throw error
    }
  }

  /**
   * The message for the user when `initialize()` found a damaged settings file
   * and went back to the defaults; `null` when it did not. Answers it once: the
   * service loads before any window exists, so start-up collects it and shows
   * it when the window can.
   */
  takeResetNotice(): string | null {
    const notice = this.resetNotice
    this.resetNotice = null
    return notice
  }

  /**
   * Get current settings (cached)
   */
  getSettings(): GlobalSettings {
    return this.settings
  }

  /**
   * Get specific setting value
   */
  getSetting<K extends keyof GlobalSettings>(key: K): GlobalSettings[K] {
    return this.settings[key]
  }

  /**
   * Update specific setting
   * @throws AppError on validation or write failure
   */
  async setSetting<K extends keyof GlobalSettings>(
    key: K,
    value: GlobalSettings[K]
  ): Promise<void> {
    // Skip $schema updates (metadata only)
    if (key === '$schema') {
      return
    }

    const previousValue = this.settings[key]

    // A setting whose read schema is lenient is checked strictly on its way in
    const strict = GLOBAL_SETTINGS_WRITE_SCHEMAS[key as string]
    const checked = strict?.safeParse(value)
    if (checked !== undefined && !checked.success) {
      throw new AppError(`Invalid settings value:\n${issueLines(checked.error.issues, key as string)}`, ErrorCode.GLOBAL_SETTINGS_VALIDATION_FAILED)
    }

    // Build new settings object
    const newSettings = {
      ...this.settings,
      [key]: value
    }

    // Validate entire settings object
    const result = GlobalSettingsSchema.safeParse(newSettings)
    if (!result.success) {
      throw new AppError(
        `Invalid settings value:\n${issueLines(result.error.issues)}`,
        ErrorCode.GLOBAL_SETTINGS_VALIDATION_FAILED
      )
    }

    // Update in-memory settings
    this.settings = result.data

    // Persist to disk
    await this.saveSettings()

    // Notify listeners
    this.notifyChange({
      settings: this.settings,
      changedKey: key as string,
      previousValue
    })
  }

  /**
   * Reset settings to defaults
   */
  async resetSettings(): Promise<void> {
    // Backup current settings
    await this.backupSettings()

    // Reset to defaults
    const previousSettings = this.settings
    this.settings = getDefaultGlobalSettings()

    // Persist
    await this.saveSettings()

    // Notify listeners
    this.notifyChange({
      settings: this.settings,
      changedKey: 'reset',
      previousValue: previousSettings
    })
  }

  /**
   * Subscribe to settings changes
   * @returns Unsubscribe function
   */
  onSettingsChanged(callback: (event: GlobalSettingsChanged) => void): () => void {
    this.changeListeners.add(callback)
    return () => {
      this.changeListeners.delete(callback)
    }
  }

  /**
   * Get settings file path (for debugging)
   */
  getSettingsPath(): string {
    return this.settingsPath
  }

  /**
   * Get settings directory path
   */
  private getSettingsDir(): string {
    return `${homedir()}/${SETTINGS_DIR}`
  }

  /**
   * Ensure settings directory exists
   * @throws AppError on directory creation failure
   */
  private async ensureSettingsDir(): Promise<void> {
    const settingsDir = this.getSettingsDir()

    try {
      await mkdir(settingsDir, { recursive: true })
    } catch (error) {
      throw new AppError(
        `Failed to create settings directory at ${settingsDir}: ${error instanceof Error ? error.message : String(error)}`,
        ErrorCode.GLOBAL_SETTINGS_DIR_CREATE_FAILED,
        error instanceof Error ? error : undefined
      )
    }
  }

  /**
   * Load settings from disk with corruption handling
   */
  private async loadSettings(): Promise<void> {
    // Check if settings file exists
    const exists = await this.fileExists(this.settingsPath)
    if (!exists) {
      // No settings file - use defaults
      this.settings = getDefaultGlobalSettings()
      // Create initial settings file
      await this.saveSettings()
      return
    }

    try {
      // Read and parse JSON
      const content = await readFile(this.settingsPath, 'utf-8')
      const rawSettings = JSON.parse(content)

      // Validate with Zod
      const result = GlobalSettingsSchema.safeParse(rawSettings)
      if (!result.success) {
        // Validation failed - handle corruption
        await this.handleCorruption('Validation failed')
        return
      }

      this.settings = result.data
    } catch (error) {
      if (error instanceof SyntaxError) {
        // JSON parse failed - handle corruption
        await this.handleCorruption('Invalid JSON')
      } else {
        // Read error
        throw new AppError(
          `Failed to read settings from ${this.settingsPath}: ${error instanceof Error ? error.message : String(error)}`,
          ErrorCode.GLOBAL_SETTINGS_READ_FAILED,
          error instanceof Error ? error : undefined
        )
      }
    }
  }

  /**
   * Save settings to disk with write serialization
   * @throws AppError on write failure
   */
  private async saveSettings(): Promise<void> {
    return this.writeMutex.runExclusive(async () => {
      try {
        if (this.loadFailed) await this.backupBeforeOverwrite()
        await atomicWriteJSON(this.settingsPath, this.settings, 2)
      } catch (error) {
        throw new AppError(
          `Failed to write settings to ${this.settingsPath}: ${error instanceof Error ? error.message : String(error)}`,
          ErrorCode.GLOBAL_SETTINGS_WRITE_FAILED,
          error instanceof Error ? error : undefined
        )
      }
    })
  }

  /**
   * Resolves once every save queued so far has ended, also a failed one (it
   * reports its own error). The quit sequence waits for it: the screen shows a
   * new value before it is on disk, and a save on a busy Windows machine took
   * up to 1.6 s, so quitting at once could lose the last change (#694).
   */
  async flush(): Promise<void> {
    await this.writeMutex.runExclusive(() => undefined)
  }

  /**
   * Handle corrupted settings file
   * 1. Copy current file to backup
   * 2. Reset to defaults
   * 3. Save defaults
   * 4. Log warning, and keep a notice for the user
   */
  private async handleCorruption(reason: string): Promise<void> {
    logger.warn('Global settings file corrupted', {
      reason,
      backupPath: this.backupPath,
      action: 'reset to defaults'
    })

    // Backup corrupted file
    const kept = await this.backupSettings()

    // Reset to defaults
    this.settings = getDefaultGlobalSettings()

    // Save defaults
    await this.saveSettings()

    this.resetNotice = `Your settings file was damaged, so all settings are back to their defaults. ${
      kept
        ? `The old file is kept as ${BACKUP_FILE} in the ${SETTINGS_DIR} folder in your home folder.`
        : 'The old file could not be kept.'
    }`
  }

  /**
   * After a failed load, keep the real file as `settings.json.bak-<timestamp>`
   * before the first save replaces it with in-memory defaults. If the copy
   * fails, the save is refused (the throw is reported as a write failure) –
   * losing the user's settings is worse than not saving. The flag is cleared
   * only once the backup exists, so a failed attempt is retried on the next save.
   */
  private async backupBeforeOverwrite(): Promise<void> {
    if (await this.fileExists(this.settingsPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      await copyFile(this.settingsPath, `${this.settingsPath}.bak-${stamp}`)
      logger.warn('Settings failed to load earlier; kept a copy before saving defaults')
    }
    this.loadFailed = false
  }

  /**
   * Backup current settings file
   * @returns Whether a copy was made
   */
  private async backupSettings(): Promise<boolean> {
    try {
      const exists = await this.fileExists(this.settingsPath)
      if (exists) {
        await copyFile(this.settingsPath, this.backupPath)
      }
      return exists
    } catch (error) {
      // Log but don't fail - backup is best-effort
      logger.warn('Failed to backup settings', {
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    }
  }

  /**
   * Check if file exists
   */
  private async fileExists(path: string): Promise<boolean> {
    try {
      await access(path, constants.R_OK)
      return true
    } catch {
      return false
    }
  }

  /**
   * Notify all listeners of settings change
   */
  private notifyChange(event: GlobalSettingsChanged): void {
    for (const listener of this.changeListeners) {
      try {
        listener(event)
      } catch (error) {
        logger.error('Error in settings change listener', error instanceof Error ? error : undefined)
      }
    }
  }
}

/** Singleton instance */
export const globalSettingsService = new GlobalSettingsService()
