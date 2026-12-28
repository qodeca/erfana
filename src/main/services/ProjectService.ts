// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ProjectService
 *
 * REFACTORING (todo017): Extract orchestration logic from IPC handlers
 *
 * Orchestrates project switching across multiple services.
 * Follows Dependency Inversion: depends on abstractions (services), not concrete implementations.
 *
 * Single Responsibility: Project lifecycle management (open, switch, close, validate)
 *
 * Owns the `ProjectSession` – the one record of which project is open. open,
 * switch and close run one at a time; the session changes only at the commit
 * step of a transition, so a failed open leaves it as it was.
 * Open/Closed: Extensible for new services without modifying existing code
 */

import { stat, realpath, lstat } from 'fs/promises'
import { normalize, sep, parse, resolve } from 'path'
import { BrowserWindow } from 'electron'
import { assertAcceptableProjectRoot, validatePath } from '../utils/pathSecurity'
import { AppError, ErrorCode } from '../../shared/errors'
import type { ProjectChanged } from '../../shared/ipc/schema'
import type { ResolvedProjectSettings } from '../../shared/ipc/project-settings-schema'
import type { ExcludeRejection, ExcludeSource } from '../../shared/ipc/files-exclude-schema'
import { ProjectPathFilter } from '../utils/projectPathFilter'
import { getPlatformConfig } from './watcher/PlatformConfig'
import type { IFileService } from '../interfaces/IFileService'
import type { IFileWatcherService } from '../interfaces/IFileWatcherService'
import type { IDirectoryWatcherService } from '../interfaces/IDirectoryWatcherService'
import type { ISettingsService } from '../interfaces/ISettingsService'
import type { IProjectSettingsService } from '../interfaces/IProjectSettingsService'
import type { IProjectLockService } from '../interfaces/IProjectLockService'
import { logger } from './LoggingService'
import { redactPath, redactedLogError } from '../utils/redactUserInput'
import { redactQuotedPaths } from '../../shared/redactQuotedPaths'
import {
  ProjectSessionStore,
  normaliseRealRoot,
  displayRootSpelling,
  type ProjectSession,
  type ProjectSessionSnapshot
} from './session/ProjectSession'
import { sweepStaleAtomicTemps } from '../utils/atomicTempSweep'
import { withTimeout, TimeoutError } from '../utils/withTimeout'
import { FILE_EVENTS } from '../../shared/ipc/file-channels'
import { refusalCode } from './project/refusalCode'
import { createSwitchWatchers, type SwitchWatchers } from './project/switchWatchers'

export interface ProjectSwitchResult {
  success: boolean
  path: string
  action: 'noop' | 'switched'
  error?: string
  /** The `ErrorCode` behind `error`, when the refusal was an `AppError` */
  errorCode?: ErrorCode
}

/** Who asked for a transition; recorded on the session for later owner checks */
export interface OpenContext {
  /** `webContents.id` of the requesting window, or null when there is none */
  senderId: number | null
  source: 'dialog' | 'recent'
}

export interface CloseContext {
  senderId: number | null
  /** `window-destroyed` and `page-reloaded` (#485) are a page ending, not the user closing */
  reason: 'user' | 'project-deleted' | 'window-destroyed' | 'page-reloaded'
  /** Close only if the session is still at this generation; a mismatch is a no-op */
  expectedGeneration?: number
}

const DEFAULT_OPEN_CONTEXT: OpenContext = { senderId: null, source: 'recent' }

/**
 * Longest one I/O step of a transition may take. A hung disk or network share
 * then fails that transition instead of holding every later one behind it.
 */
const TRANSITION_STEP_TIMEOUT_MS = 15_000

/** Await one I/O step of a transition, time-boxed */
function step<T>(operation: Promise<T>, what: string): Promise<T> {
  return withTimeout(operation, TRANSITION_STEP_TIMEOUT_MS, what)
}

/** Same case rule as `canonicalizePath`, for a path that is already resolved */
function foldCase(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p
}

/**
 * Canonicalize path for comparison
 * - Normalize separators
 * - Remove trailing separators
 * - Resolve symlinks
 * - Case fold on Windows
 */
async function canonicalizePath(p: string): Promise<string> {
  // Normalize separators
  let n = normalize(p)

  // Preserve root; trim trailing separators only past root length
  const root = parse(n).root
  while (n.length > root.length && n.endsWith(sep)) {
    n = n.slice(0, -1)
  }

  // Resolve symlinks if possible
  let r = n
  try {
    r = await realpath(n)
  } catch {
    // ignore, fallback to normalized path
  }

  // Case fold only on Windows (case-insensitive by default)
  if (process.platform === 'win32') {
    r = r.toLowerCase()
  }
  return r
}

/**
 * Rejections listed per source in the log line. A cloned repository's list is
 * untrusted and uncapped in length – every entry past the 256th is rejected –
 * so the line carries the full count and only the first ones.
 */
const MAX_LOGGED_EXCLUDE_REJECTIONS = 64

/**
 * Log the rejected `files.exclude` entries: one `warn` per source that has any,
 * by index and reason only – an entry's text can name a user's folder (#211).
 */
function logExcludeRejections(rejections: readonly ExcludeRejection[]): void {
  const bySource = new Map<ExcludeSource, Array<{ index: number; reason: string }>>()
  for (const { source, index, reason } of rejections) {
    const list = bySource.get(source) ?? []
    list.push({ index, reason })
    bySource.set(source, list)
  }
  for (const [source, rejected] of bySource) {
    logger.warn('Project switch: files.exclude entries rejected', {
      source,
      rejectedCount: rejected.length,
      rejected: rejected.slice(0, MAX_LOGGED_EXCLUDE_REJECTIONS)
    })
  }
}

/**
 * Broadcast project change to all renderer processes. The only sender of
 * `project:changed`; `generation` is the session's, so a listener can tell a
 * stale event from a current one.
 */
function broadcastProjectChanged(payload: ProjectChanged): void {
  const windows = BrowserWindow.getAllWindows()
  for (const win of windows) {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send(FILE_EVENTS.projectChanged, payload)
      } catch {
        // ignore send errors for destroyed windows
      }
    }
  }
}

export class ProjectService {
  private readonly sessionStore = new ProjectSessionStore()
  // Tail of the transition queue; always resolves, so one failure never blocks the next
  private transitionTail: Promise<unknown> = Promise.resolve()
  // The settings loaded for the open in flight; the commit hands them to the settings cache
  private settingsForCommit: ResolvedProjectSettings | null = null

  /** Read-only view of the open project; this service is its only writer */
  readonly session: ProjectSession = this.sessionStore
  /** Suspend, resume and end the watchers around the commit (#478, plan decision 18) */
  private readonly watchers: SwitchWatchers

  constructor(
    private fileService: IFileService,
    private fileWatcherService: IFileWatcherService,
    private directoryWatcherService: IDirectoryWatcherService,
    private settingsService: ISettingsService,
    private projectSettingsService: IProjectSettingsService,
    private projectLockService: IProjectLockService
  ) {
    this.fileService.bindSession?.(this.sessionStore)
    this.fileWatcherService.bindSession?.(this.sessionStore)
    this.watchers = createSwitchWatchers(fileWatcherService, directoryWatcherService)
    // The services and the settings cache follow the session, so they cannot drift from it
    this.sessionStore.onChange((_prev, next) => {
      this.updateServices(next?.root ?? '')
      if (next && this.settingsForCommit) {
        this.projectSettingsService.setCurrentSettings(this.settingsForCommit)
      } else {
        this.projectSettingsService.clearSettings()
      }
      this.settingsForCommit = null
    })
  }

  /**
   * Run `task` after every earlier transition has settled. A second open waits
   * for the first, so a double-click on two recents ends with the second
   * project open, never with both half-applied.
   */
  private serialise<T>(task: () => Promise<T>): Promise<T> {
    const result = this.transitionTail.then(task)
    this.transitionTail = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  /**
   * Check if the new path is the open project
   * Uses canonical comparison (resolves symlinks, case-insensitivity)
   */
  private async isSameProject(open: ProjectSessionSnapshot, newPath: string): Promise<boolean> {
    return foldCase(open.realRoot) === (await canonicalizePath(newPath))
  }

  /**
   * Point the services at the session's root. Runs from the session's
   * `onChange`, never directly: '' means no project.
   */
  private updateServices(root: string): void {
    this.fileService.setProjectPath(root)
    this.directoryWatcherService.setProjectPath(root)
  }

  /**
   * Build the path filter (#211, design D7). One path filter – exclude list,
   * hidden names, ignore patterns – is built per project open and the same
   * instance goes to the tree walk and the directory watcher, so both drop the
   * same paths and the walk hints the file service records on it reach the
   * watcher's plan. A fresh filter also restarts the matcher's tripwire.
   * Built before the commit, so a failure here leaves the session untouched.
   */
  private buildPathFilter(
    projectPath: string,
    settings: ResolvedProjectSettings,
    caseSensitive: boolean
  ): ProjectPathFilter {
    logExcludeRejections(settings.excludeRejections)
    return new ProjectPathFilter(projectPath, {
      exclude: settings.excludePatterns,
      hiddenPatterns: settings.treeHiddenPatterns,
      ignorePatterns: settings.watcherIgnorePatterns,
      caseSensitive
    })
  }

  /**
   * Hand the loaded settings and the filter to the services (after the commit)
   */
  private applyProjectSettings(settings: ResolvedProjectSettings, pathFilter: ProjectPathFilter): void {
    this.fileService.setHiddenPatterns(settings.treeHiddenPatterns)
    this.fileService.setPathFilter(pathFilter)
    this.directoryWatcherService.setPathFilter(pathFilter)
  }

  /**
   * Persist project change to settings
   */
  private async persistProjectChange(newPath: string): Promise<void> {
    // Persist last project path
    await this.settingsService.setLastProjectPath(newPath)

    // Add to recent projects (max MAX_RECENT_PROJECTS) - CRITICAL: Updates timestamp!
    const projectName = parse(newPath).base || newPath
    await this.settingsService.addRecentProject(newPath, projectName)
  }

  /**
   * Give back the lock a failed open took. The session and the settings cache
   * need no rollback: neither was changed.
   * Best-effort: continues on error
   */
  private abandonOpen(newProjectPath: string, lockLogMessage: string): void {
    // Release the lock we just acquired (fire-and-forget)
    step(this.projectLockService.releaseLock(newProjectPath), 'Project lock release').catch((e) => {
      logger.warn(lockLogMessage, {
        projectPath: redactPath(newProjectPath),
        error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
      })
    })
  }

  /**
   * Switch to a new project
   *
   * Runs after every earlier open/switch/close has finished. Orchestrates the
   * entire project switching flow; the session changes only at step 7:
   * 1. Security validation
   * 2. Check if same project (no-op)
   * 3. Acquire project lock (multi-instance support)
   * 4. Validate directory exists
   * 5. (nothing is stopped yet, so a failure up to here leaves every watch running)
   * 6. Load and validate project settings; build the path filter
   * 7. Suspend the watchers, commit the session (services follow through
   *    `onChange`), end the old project's file watches
   * 8. Apply project settings
   * 9. Persist settings
   * 10. Broadcast change
   * 11. Release old project lock (after successful switch)
   * 12. On a failure in 1-7 the session is untouched (keeps old lock, releases new lock);
   *     watchers suspended before the failure follow again
   *
   * @throws Error if validation fails or operation fails
   */
  switchProject(
    newProjectPath: string,
    ctx: OpenContext = DEFAULT_OPEN_CONTEXT
  ): Promise<ProjectSwitchResult> {
    return this.serialise(() => this.performSwitch(newProjectPath, ctx))
  }

  private async performSwitch(
    requestedPath: string,
    ctx: OpenContext
  ): Promise<ProjectSwitchResult> {
    const openSnapshot = this.sessionStore.current()
    const oldProjectPath = openSnapshot?.root ?? null
    const switchStart = performance.now()
    logger.info('Project switch: starting', {
      oldPath: oldProjectPath ? redactPath(oldProjectPath) : null,
      newPath: redactPath(requestedPath),
      source: ctx.source
    })

    // 1. SECURITY: Validate path before any operations
    try {
      await step(validatePath(requestedPath), 'Project path validation')
    } catch (error) {
      if (error instanceof AppError) {
        return {
          success: false,
          path: oldProjectPath || '',
          action: 'noop',
          error: `Security validation failed: ${error.message}`,
          errorCode: await refusalCode(requestedPath, error.code)
        }
      }
      throw error
    }
    logger.debug('Project switch: security validation passed')
    const resolvedPath = resolve(requestedPath)

    // 1b. Resolve the path once, natively. On Windows the spelling realpath
    // returns (on-disk case, long names) is the one the project is known by
    // from here on: lock, session, recents and the renderer all get it, so one
    // project never shows under two spellings. The same value is the session's
    // `realRoot`, so the commit below needs no second realpath.
    let realRoot: string
    try {
      realRoot = normaliseRealRoot(
        await step(realpath(resolvedPath), 'Project path resolution').catch(async (error) => {
          if (error instanceof TimeoutError) throw error
          // A plain folder that cannot be resolved falls back to its typed path;
          // a link or junction whose target cannot be resolved is never opened
          // unchecked, since where it leads is not known
          const link = await lstat(resolvedPath).catch(() => null)
          if (link?.isSymbolicLink()) {
            throw new AppError(
              'Cannot open a directory link whose target could not be resolved',
              ErrorCode.SYMLINK_ATTACK
            )
          }
          return resolvedPath
        })
      )
    } catch (error) {
      if (error instanceof TimeoutError) {
        return {
          success: false,
          path: oldProjectPath || '',
          action: 'noop',
          error: error.message
        }
      }
      if (error instanceof AppError) {
        return {
          success: false,
          path: oldProjectPath || '',
          action: 'noop',
          error: `Security validation failed: ${error.message}`,
          errorCode: error.code
        }
      }
      throw error
    }

    // 1c. The project is the folder the path leads to, not the one it is named
    // by: a link chain to a volume root or system folder must not open as a
    // project. Checked before the lock, on the one realpath above.
    try {
      assertAcceptableProjectRoot(realRoot)
    } catch (error) {
      if (error instanceof AppError) {
        logger.warn('Project switch: canonical root refused', {
          code: error.code,
          path: redactPath(realRoot)
        })
        return {
          success: false,
          path: oldProjectPath || '',
          action: 'noop',
          error: `Security validation failed: ${error.message}`,
          errorCode: error.code
        }
      }
      throw error
    }
    const newProjectPath = displayRootSpelling(resolvedPath, realRoot, process.platform)

    // 2. Check if same project (canonical comparison)
    if (openSnapshot) {
      const isSame = await step(this.isSameProject(openSnapshot, newProjectPath), 'Same-project check')
      if (isSame) {
        return {
          success: true,
          path: newProjectPath,
          action: 'noop'
        }
      }
    }

    // 3. Try to acquire project lock (multi-instance support)
    const lockResult = await step(this.projectLockService.acquireLock(newProjectPath), 'Project lock')
    if (lockResult.status === 'already_locked') {
      // Focus existing window and exit silently
      await step(this.projectLockService.requestFocus(newProjectPath), 'Focus request')
      logger.info('Project already locked, focused existing instance', {
        projectPath: redactPath(newProjectPath),
        holderPid: lockResult.holderPid,
        holderHostname: lockResult.holderHostname
      })
      return {
        success: false,
        path: oldProjectPath || '',
        action: 'noop',
        error: 'focused_existing'
      }
    }
    if (lockResult.status === 'error') {
      // Log warning but allow project to open (graceful degradation)
      logger.warn('Lock acquisition failed, continuing with project open', {
        projectPath: redactPath(newProjectPath),
        error: redactQuotedPaths(lockResult.message ?? '')
      })
    }

    // Everything that can fail runs in this try and ends at the commit. Once
    // the session has changed there is nothing to abandon: the steps after it
    // are guarded one by one and never undo the open.
    let projectSettings: ResolvedProjectSettings
    let pathFilter: ProjectPathFilter
    let generation: number
    let suspended = false
    try {
      // 4. Validate directory exists and is accessible
      const stats = await step(stat(newProjectPath), 'Project folder check').catch((error) => {
        if (error instanceof TimeoutError) throw error
        const originalError = error instanceof Error ? error : undefined
        throw new AppError(
          'Project directory not found or not accessible',
          ErrorCode.PROJECT_NOT_FOUND,
          originalError
        )
      })

      if (!stats.isDirectory()) {
        throw new AppError(
          'Selected path is not a directory',
          ErrorCode.PROJECT_NOT_DIRECTORY
        )
      }

      // 6. Load and validate project settings
      try {
        projectSettings = await step(
          this.projectSettingsService.loadSettings(newProjectPath),
          'Project settings load'
        )
      } catch (error) {
        // Settings validation failed - block project open
        this.abandonOpen(newProjectPath, 'Failed to release lock after settings validation failure')

        if (error instanceof AppError) {
          return {
            success: false,
            path: oldProjectPath || '',
            action: 'noop',
            error: error.message
          }
        }
        throw error
      }
      logger.debug('Project switch: settings loaded', {
        hiddenPatternCount: projectSettings.treeHiddenPatterns.length,
        ignorePatternCount: projectSettings.watcherIgnorePatterns.length,
        excludePatternCount: projectSettings.excludePatterns.length
      })

      const caseSensitive = getPlatformConfig().caseSensitive
      pathFilter = this.buildPathFilter(newProjectPath, projectSettings, caseSensitive)
      // 7. Suspend the watchers only now, just before the commit: only
      // synchronous steps follow, so a failure above left every watch running
      const watcherSuspendStart = performance.now()
      suspended = true
      await this.watchers.suspend()
      logger.debug('Project switch: watchers suspended', { durationMs: Math.round(performance.now() - watcherSuspendStart) })
      // Commit: swap the session. The services take the new path, and the
      // settings cache the loaded settings, in `onChange`.
      this.settingsForCommit = projectSettings
      generation = this.sessionStore.commit({
        root: newProjectPath,
        realRoot,
        caseSensitive,
        ownerWebContentsId: ctx.senderId
      })
      logger.debug('Project switch: session committed', { generation })
    } catch (error) {
      // The session was not changed. Release the new lock.
      // Note: Old project lock is NOT released here - we keep it if switch fails
      this.settingsForCommit = null
      this.abandonOpen(newProjectPath, 'Failed to release lock during rollback')
      if (suspended) await this.watchers.resume()

      const durationMs = Math.round(performance.now() - switchStart)
      const message = error instanceof Error ? error.message : String(error)
      logger.error('Project switch: failed', redactedLogError(error), {
        stage: 'pre-commit',
        durationMs,
        path: redactPath(newProjectPath)
      })

      return {
        success: false,
        path: oldProjectPath || '',
        action: 'noop',
        error: message,
        errorCode: error instanceof AppError ? error.code : undefined
      }
    }

    // Nothing of the old project may stay live in the new session
    await this.watchers.end(generation, 'project-switch')

    // 8. Apply project settings to services
    this.afterCommit('apply project settings', () =>
      this.applyProjectSettings(projectSettings, pathFilter)
    )

    // 9. Persist project change. The project is open from here on, so a
    // failure to remember it is logged and does not undo the open.
    try {
      await step(this.persistProjectChange(newProjectPath), 'Saving the opened project')
    } catch (e) {
      logger.warn('Project switch: could not persist the opened project', {
        error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
      })
    }

    // 10. Broadcast change to renderers
    this.afterCommit('broadcast project change', () =>
      broadcastProjectChanged({
        oldPath: oldProjectPath,
        newPath: newProjectPath,
        generation
      })
    )

    // Temp files an interrupted save left behind: background, best effort
    this.afterCommit('sweep temp files', () => {
      void sweepStaleAtomicTemps(newProjectPath)
    })

    // 11. Release old project lock AFTER successful switch
    // This ensures we don't lose lock on old project if switch fails
    if (oldProjectPath) {
      this.afterCommit('release old lock', () => {
        step(this.projectLockService.releaseLock(oldProjectPath), 'Old project lock release').catch((e) => {
          logger.warn('Failed to release old project lock', {
            projectPath: redactPath(oldProjectPath),
            error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
          })
        })
      })
    }

    const durationMs = Math.round(performance.now() - switchStart)
    logger.info('Project switch: completed', { durationMs, generation, note: 'git watcher/polling will be started by renderer' })

    return {
      success: true,
      path: newProjectPath,
      action: 'switched'
    }
  }

  /**
   * Run one step that follows the commit. The project is already open, so a
   * failure is logged and the rest of the transition still runs.
   */
  private afterCommit(what: string, run: () => void): void {
    try {
      run()
    } catch (e) {
      logger.warn(`Project switch: could not ${what}`, {
        error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
      })
    }
  }

  /**
   * Close the open project: release its lock, stop the watchers, commit `null`,
   * forget the last path, tell the renderers. Runs after any open or switch
   * already queued. With `expectedGeneration`, a project opened in the meantime
   * is left alone; a page-end close (`window-destroyed`, `page-reloaded`) from a
   * window that does not own the open project is ignored.
   */
  close(ctx: CloseContext): Promise<void> {
    return this.serialise(() => this.performClose(ctx))
  }

  private async performClose(ctx: CloseContext): Promise<void> {
    const open = this.sessionStore.current()
    if (!open) return
    if (ctx.expectedGeneration !== undefined && ctx.expectedGeneration !== open.generation) {
      logger.debug('Project close: skipped, the project changed meanwhile', {
        reason: ctx.reason,
        expectedGeneration: ctx.expectedGeneration,
        generation: open.generation
      })
      return
    }
    const pageEnded = ctx.reason === 'window-destroyed' || ctx.reason === 'page-reloaded'
    const owner = open.ownerWebContentsId
    if (pageEnded && owner !== null && owner !== ctx.senderId) {
      logger.debug('Project close: skipped, the project belongs to another window', {
        generation: open.generation
      })
      return
    }
    logger.info('Project close: starting', { reason: ctx.reason, generation: open.generation })

    try {
      await step(this.projectLockService.releaseLock(open.root), 'Project lock release')
    } catch (e) {
      logger.warn('Failed to release project lock on close', {
        projectPath: redactPath(open.root),
        error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
      })
    }
    await this.watchers.suspend()
    const generation = this.sessionStore.commit(null)
    await this.watchers.end(generation, 'project-closed')

    // A page ending (window closed or reloaded) is not the user forgetting the project
    if (!pageEnded) {
      try {
        await step(this.settingsService.clearLastProjectPath(), 'Clearing the last project path')
      } catch (e) {
        logger.warn('Project close: could not clear the last project path', {
          error: e instanceof Error ? redactQuotedPaths(e.message) : String(e)
        })
      }
    }

    this.afterCommit('broadcast project change', () =>
      broadcastProjectChanged({ oldPath: open.root, newPath: null, generation })
    )
  }
}
