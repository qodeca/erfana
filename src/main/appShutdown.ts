// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the app does between the confirmed quit and `app.exit(0)`: the project lock is released first, then file
 * watchers, terminals, previews and git watchers are disposed, all bounded in time.
 *
 * `before-quit` in `index.ts` decides whether the app quits, and starts this once.
 */
import { app } from 'electron'
import { join } from 'path'
import { disposeBrowserForQuit } from './services/browser/browserAppSetup'
import { QUIT_TRACE_FILE, startConptyHostReaper } from './services/conptyHostReaper'
import { directoryWatcherService } from './services/DirectoryWatcherService'
import { fileWatcherService } from './services/FileWatcherService'
import { gitPollingService } from './services/GitPollingService'
import { gitStatusService } from './services/GitStatusService'
import { gitWatcherService } from './services/GitWatcherService'
import { globalSettingsService } from './services/GlobalSettingsService'
import { killActiveLibreOfficeProbes } from './services/import'
import { loggingService, logger } from './services/LoggingService'
import { projectLockService } from './services/ProjectLockService'
import { terminalService } from './services/TerminalService'
import { whisperModelManager } from './services/WhisperModelManager'
import { disposeWithin } from './utils/disposeWithin'
import { isBenignShutdownTimerError } from './utils/isBenignShutdownTimerError'
import { armLastResortExit, LAUNCHER_WAIT_MS, runQuitSequence, waitBounded } from './utils/quitSequence'

/** Bound on the disposers that run together, after the lock release. */
const SHUTDOWN_TIMEOUT_MS = 2_000

/**
 * Bound on the priority lock release (#60).
 *
 * The release still runs first — the next launch must not wait out heartbeat
 * staleness — but a disposer that never settles (an unreachable network share,
 * a wedged fsync) used to keep `before-quit` awaiting forever, so `app.exit(0)`
 * was never reached and the app stayed alive with no window. Short, because it
 * is a local file unlink on the happy path.
 */
const LOCK_DISPOSE_TIMEOUT_MS = 1_000

/**
 * Shutdown-scoped uncaught-exception guard.
 *
 * During teardown a chokidar `awaitWriteFinish` throttle timer (FileWatcherService)
 * can call `setTimeout` just as Node's timer subsystem is being dismantled, throwing
 * a synchronous "reading 'expiry'" TypeError from `node:internal/timers`. We're
 * already exiting, so it's benign – but as an uncaught exception it crashes the main
 * process and leaves file handles locked (the e2e `EBUSY` teardown timeout on Windows).
 *
 * Registering ANY `uncaughtException` listener also suppresses Electron's native crash
 * dialog (Electron only shows it when it is the sole listener), so this handler is
 * installed only for the shutdown window – normal-operation crashes keep the dialog.
 */
function handleShutdownException(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  if (isBenignShutdownTimerError(err)) {
    logger.warn('Suppressed benign timer race during shutdown (chokidar awaitWriteFinish throttle)', {
      error: message
    })
    return
  }
  logger.error(
    'Uncaught exception during shutdown',
    err instanceof Error ? err : undefined,
    { error: message }
  )
}

/** The handler bundles start-up made; `null` for one it did not get to. */
export interface ShutdownHandlers {
  readonly claudeStatus: { dispose: () => Promise<void> } | null
  readonly previews: { dispose: () => Promise<void> } | null
}

/**
 * Shuts the app down. Call once: the quit guard sees to it.
 *
 * @returns resolves after `app.exit(0)` was called, which every path reaches
 */
export function runAppShutdown(handlers: ShutdownHandlers): Promise<void> {
  // app.exit(0) below skips `will-quit`, so a running LibreOffice probe is killed here.
  killActiveLibreOfficeProbes()

  // Install the guard synchronously, before the first await, so an already-queued
  // chokidar read callback can't crash the process before the handler is registered.
  process.on('uncaughtException', handleShutdownException)

  // Last resort: a step that never settles must not leave the app un-quittable (the
  // guard blocks every later quit). Not unref'd.
  armLastResortExit(() => app.exit(0))
  let launcherDone: Promise<void> = Promise.resolve()

  return runQuitSequence(
    [
      () => {
        // Windows (#305): a hidden helper (started by a short launcher, so it outlives us)
        // that force-ends us if teardown hangs and then
        // ends every console host, terminal shell and process they started that is still
        // running. Started FIRST so a main thread that blocks in a disposer is still
        // force-ended, and outside the dispose race so it always runs. The quit moment it
        // records is the start of the shutdown; no terminal is created after it. What it
        // saw and ended is written to QUIT_TRACE_FILE in the log folder.
        terminalService.beginShutdown()
        const quitHelper = startConptyHostReaper({
          shells: terminalService.getLiveShells(),
          tracePath: join(loggingService.getLogsDir(), QUIT_TRACE_FILE),
          treeKillSkipped: terminalService.treeKillSkipped()
        })
        launcherDone = quitHelper.launcherDone
        logger.info('App quitting, cleaning up services', {
          quitHelperStarted: quitHelper.started,
          quitTrace: QUIT_TRACE_FILE
        })
      },
      // Priority: lock release runs first and alone, so the next launch can open
      // the project without waiting for heartbeat staleness — but bounded, so a
      // disposer that never settles cannot strand the process short of app.exit(0).
      () =>
        disposeWithin(
          'projectLockService.dispose()',
          () => projectLockService.dispose(),
          LOCK_DISPOSE_TIMEOUT_MS
        ),
      // Best-effort: the remaining disposers run together, bounded by the same helper the
      // lock release uses — so the timer is cleared on both branches and a timeout leaves a
      // log line instead of passing silently. `Promise.allSettled` swallows individual
      // failures so one bad disposer can't cancel the others.
      () =>
        disposeWithin(
          'best-effort disposers',
          async () => {
            await Promise.allSettled([
              globalSettingsService.flush(), // a setting changed just before the quit reaches disk (#694)
              fileWatcherService.dispose(),
              directoryWatcherService.dispose(),
              terminalService.dispose(),
              handlers.claudeStatus ? handlers.claudeStatus.dispose() : Promise.resolve(),
              handlers.previews ? handlers.previews.dispose() : Promise.resolve(),
              gitWatcherService.dispose(),
              gitStatusService.dispose(),
              disposeBrowserForQuit(), // spec 025: cookies reach disk, local-file servers close
              whisperModelManager.dispose() // aborts an in-flight download; its temp file goes now
            ])
          },
          SHUTDOWN_TIMEOUT_MS
        ),
      // Sync disposer — always runs after the race
      () => {
        gitPollingService.dispose()
        // electron-log writes synchronously, so this line is on disk before the process exits
        logger.info('App quit: disposers done, exiting')
      },
      // Last: the quit helper's launcher is inside libuv's kill-on-close job until it has
      // started the helper, so wait for it (bounded; it is usually long done by now). Only
      // the launcher is waited for, never the helper (#305)
      async () => {
        const { settled, waitedMs } = await waitBounded(launcherDone, LAUNCHER_WAIT_MS)
        logger.info('App quit: quit helper launcher wait', { settled, waitedMs })
      }
    ],
    () => app.exit(0),
    (error) =>
      logger.error('App quit: a shutdown step threw', error instanceof Error ? error : undefined, {
        error: error instanceof Error ? error.message : String(error)
      })
  )
}
