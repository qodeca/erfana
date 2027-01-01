// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * SettingsService - Persistent storage for application settings
 *
 * Uses electron-store for persistent key-value storage.
 * Note: electron-store is ES Module, so we use dynamic import()
 */

import { Mutex } from 'async-mutex'
import { MonotonicTimestampGenerator } from './MonotonicTimestampGenerator'
import { ProjectPathChecker } from './ProjectPathChecker'
import { RecentProjectsDeduplicator } from './RecentProjectsDeduplicator'
import { RecentProjectsRepository } from './RecentProjectsRepository'
import { MAX_RECENT_PROJECTS } from '../../shared/constants'
import { logger } from './LoggingService'

export interface RecentProject {
  path: string
  name: string
  lastOpened: number // timestamp
}

interface Settings {
  lastProjectPath?: string
  projectFilterMode?: string
  directoryWatchDepth?: number | null
  recentProjects?: RecentProject[]
  lastTimestamp?: number // RELIABILITY FIX (todo013): Persist for monotonic timestamps across restarts
}

// Copilot removed: no approved tools management

type StoreLike<T> = {
  get: <K extends keyof T>(key: K) => T[K] | undefined
  set: <K extends keyof T>(key: K, value: T[K]) => void
  delete: (key: keyof T) => void
}

/**
 * Creates a typed electron-store instance
 *
 * Note: electron-store is an ES Module with complex internal types that don't
 * export a compatible constructor signature. This factory encapsulates the
 * necessary type assertion in one place.
 *
 * The `projectName` option is required by the underlying `conf` package when
 * `cwd` isn't available (e.g., before app.whenReady()).
 */
async function createElectronStore<T>(name: string): Promise<StoreLike<T>> {
  const module = await import('electron-store')
  const ElectronStore = module.default as unknown as new (opts: {
    name: string
    projectName?: string
  }) => StoreLike<T>
  return new ElectronStore({ name, projectName: 'erfana' })
}

export class SettingsServiceError extends Error {
  constructor(
    message: string,
    public operation: string,
    public originalError?: Error
  ) {
    super(message)
    this.name = 'SettingsServiceError'
  }
}

/** Start-up check of the whole recent list; nothing waits for it */
const STALE_CHECK_TIMEOUT_MS = 5_000

export class SettingsService {
  /**
   * FIXED (Issue #4): Changed from `any` to conceptually `Store<Settings>`
   * Note: Using `any` due to TypeScript limitations with dynamic ES Module imports.
   * The actual runtime type is ElectronStore<Settings> with methods: get, set, delete
   */
  private store: StoreLike<Settings> | null
  private storePromise: Promise<StoreLike<Settings>>

  // Guards read-change-save of the recent list. Never held during a file check (a drive may hang).
  private recentProjectsMutex = new Mutex()

  // REFACTORING (todo014-016): Extract responsibilities to dedicated classes
  private timestampGenerator = new MonotonicTimestampGenerator()
  private pathChecker = new ProjectPathChecker()
  private deduplicator = new RecentProjectsDeduplicator(this.pathChecker)
  private repository: RecentProjectsRepository | null = null

  constructor() {
    this.store = null
    this.storePromise = createElectronStore<Settings>('erfana-settings').then((instance) => {
      this.store = instance

      // Initialize repository with store
      this.repository = new RecentProjectsRepository(instance)

      // Restore persisted timestamp
      const persistedTimestamp = this.repository.getLastTimestamp()
      if (persistedTimestamp && typeof persistedTimestamp === 'number') {
        this.timestampGenerator.restore(persistedTimestamp)
      }

      return instance
    })
  }

  /** Settles once the store is built or its build failed (then it rejects). */
  async storeBuilt(): Promise<void> {
    await this.storePromise
  }

  private async ensureStore(): Promise<StoreLike<Settings>> {
    if (!this.store) {
      await this.storePromise
    }
    // non-null after awaiting promise
    return this.store as StoreLike<Settings>
  }

  private async ensureRepository(): Promise<RecentProjectsRepository> {
    await this.ensureStore()
    if (!this.repository) {
      throw new Error('Repository not initialized')
    }
    return this.repository
  }

  async getLastProjectPath(): Promise<string | null> {
    try {
      const store = await this.ensureStore()
      return store.get('lastProjectPath') || null
    } catch (error) {
      logger.error('Failed to get last project path', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to retrieve last project path from settings',
        'getLastProjectPath',
        error instanceof Error ? error : undefined
      )
    }
  }

  async setLastProjectPath(path: string): Promise<void> {
    try {
      const store = await this.ensureStore()
      store.set('lastProjectPath', path)
    } catch (error) {
      logger.error('Failed to set last project path', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to save last project path to settings',
        'setLastProjectPath',
        error instanceof Error ? error : undefined
      )
    }
  }

  async clearLastProjectPath(): Promise<void> {
    try {
      const store = await this.ensureStore()
      store.delete('lastProjectPath')
    } catch (error) {
      logger.error('Failed to clear last project path', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to clear last project path from settings',
        'clearLastProjectPath',
        error instanceof Error ? error : undefined
      )
    }
  }

  // Approved Tools Management removed

  // Project Filter Mode Management

  async getProjectFilterMode(): Promise<string> {
    try {
      const store = await this.ensureStore()
      // Default to 'all' mode
      return store.get('projectFilterMode') || 'all'
    } catch (error) {
      logger.error('Failed to get project filter mode', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to retrieve project filter mode from settings',
        'getProjectFilterMode',
        error instanceof Error ? error : undefined
      )
    }
  }

  async setProjectFilterMode(mode: string): Promise<void> {
    try {
      const store = await this.ensureStore()
      store.set('projectFilterMode', mode)
    } catch (error) {
      logger.error('Failed to set project filter mode', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to save project filter mode to settings',
        'setProjectFilterMode',
        error instanceof Error ? error : undefined
      )
    }
  }

  // Directory watcher depth (performance tuning)
  async getDirectoryWatchDepth(): Promise<number | undefined> {
    try {
      const store = await this.ensureStore()
      const v = store.get('directoryWatchDepth')
      if (v === null || v === undefined) return undefined
      if (typeof v === 'number' && v >= 0) return v
      return undefined
    } catch (error) {
      logger.error('Failed to get directory watch depth', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to retrieve directory watch depth from settings',
        'getDirectoryWatchDepth',
        error instanceof Error ? error : undefined
      )
    }
  }

  async setDirectoryWatchDepth(depth: number | null): Promise<void> {
    try {
      const store = await this.ensureStore()
      // null clears to undefined behavior (chokidar unlimited)
      store.set('directoryWatchDepth', depth === null ? null : Math.max(0, Math.floor(depth)))
    } catch (error) {
      logger.error('Failed to set directory watch depth', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to save directory watch depth to settings',
        'setDirectoryWatchDepth',
        error instanceof Error ? error : undefined
      )
    }
  }

  // Recent Projects Management (max MAX_RECENT_PROJECTS)

  async getRecentProjects(): Promise<RecentProject[]> {
    try {
      const repository = await this.ensureRepository()
      return repository.getAll()
    } catch (error) {
      logger.error('Failed to get recent projects', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to retrieve recent projects from settings',
        'getRecentProjects',
        error instanceof Error ? error : undefined
      )
    }
  }

  /**
   * Add a project at the front of the recent list, or move it there.
   *
   * Entries whose drive does not answer in time are kept and do not hold up
   * the open (see RecentProjectsDeduplicator).
   */
  async addRecentProject(path: string, name: string): Promise<void> {
    try {
      const repository = await this.ensureRepository()
      const samePaths = await this.findPathsOfSameProject(repository.getAll(), path)

      await this.recentProjectsMutex.runExclusive(() => {
        // Read again: the list may have changed during the check
        const otherProjects = repository.getAll().filter((p) => !samePaths.has(p.path))

        // REFACTORING (todo015): Use timestamp generator for monotonic timestamps
        const timestamp = this.timestampGenerator.generate()

        // REFACTORING (todo016): Use repository for persistence
        repository.saveLastTimestamp(timestamp)

        // Add new entry at the front
        const newProject: RecentProject = {
          path, // Store original path (not canonical) for display
          name,
          lastOpened: timestamp
        }

        // Keep only the most recent projects
        repository.save([newProject, ...otherProjects].slice(0, MAX_RECENT_PROJECTS))
      })
    } catch (error) {
      logger.error('Failed to add recent project', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to save recent project to settings',
        'addRecentProject',
        error instanceof Error ? error : undefined
      )
    }
  }

  async removeRecentProject(path: string): Promise<void> {
    try {
      const repository = await this.ensureRepository()
      const samePaths = await this.findPathsOfSameProject(repository.getAll(), path)

      await this.recentProjectsMutex.runExclusive(() => {
        // Read again: the list may have changed during the check
        repository.save(repository.getAll().filter((p) => !samePaths.has(p.path)))
      })
    } catch (error) {
      logger.error('Failed to remove recent project', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to remove recent project from settings',
        'removeRecentProject',
        error instanceof Error ? error : undefined
      )
    }
  }

  /** `path` itself plus every listed path that leads to the same folder (symlink, letter case) */
  private async findPathsOfSameProject(
    projects: RecentProject[],
    path: string
  ): Promise<Set<string>> {
    // REFACTORING (todo014): Use deduplicator for canonical path comparison
    const others = new Set(await this.deduplicator.removeDuplicates(projects, path))
    return new Set([path, ...projects.filter((p) => !others.has(p)).map((p) => p.path)])
  }

  /**
   * Remove stale projects from recent list (projects that no longer exist)
   *
   * Only an entry proven gone is removed; one that is out of reach (offline
   * or unmounted drive, no permission) or does not answer in time stays.
   *
   * RELIABILITY FIX (todo012): Clean up deleted projects on app startup
   * to free up slots for valid projects
   */
  async cleanupStaleProjects(): Promise<void> {
    try {
      const repository = await this.ensureRepository()
      const projects = repository.getAll()
      const checks = await Promise.all(
        projects.map((project) => this.pathChecker.check(project.path, STALE_CHECK_TIMEOUT_MS))
      )
      const gone = projects.filter((_, i) => checks[i].status === 'gone')
      if (gone.length === 0) return

      await this.recentProjectsMutex.runExclusive(() => {
        // Read again: the list may have changed during the check. An entry with
        // another time was opened since then, so its check no longer counts.
        const current = repository.getAll()
        const validProjects = current.filter(
          (p) => !gone.some((g) => g.path === p.path && g.lastOpened === p.lastOpened)
        )

        // Only write if something changed
        const removedCount = current.length - validProjects.length
        if (removedCount === 0) return
        repository.save(validProjects)
        logger.info('Cleaned up stale projects from recent list', { removedCount })
      })
    } catch (error) {
      logger.error('Failed to cleanup stale projects', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to cleanup stale projects from settings',
        'cleanupStaleProjects',
        error instanceof Error ? error : undefined
      )
    }
  }

  async clearRecentProjects(): Promise<void> {
    // Use mutex to prevent race conditions
    const release = await this.recentProjectsMutex.acquire()
    try {
      const repository = await this.ensureRepository()
      repository.clear()
    } catch (error) {
      logger.error('Failed to clear recent projects', error instanceof Error ? error : undefined)
      throw new SettingsServiceError(
        'Failed to clear recent projects from settings',
        'clearRecentProjects',
        error instanceof Error ? error : undefined
      )
    } finally {
      release()
    }
  }
}

// Singleton instance
export const settingsService = new SettingsService()
