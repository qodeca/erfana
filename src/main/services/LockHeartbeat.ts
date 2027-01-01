// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * LockHeartbeat — polling timer, heartbeat write, and powerMonitor integration
 * for ProjectLockService file-based locks.
 *
 * Extracted from ProjectLockService (D2b) so the polling/heartbeat machinery
 * lives in a single self-contained file, injected via LockHeartbeatService.
 */

import type { Clock } from '../utils/Clock'
import type { PowerMonitorLike } from '../utils/PowerMonitorLike'
import type { LockInfo } from '../../shared/ipc/project-lock-schema'
import { atomicWriteJSON } from '../utils/atomicWrite'
import { logger } from './LoggingService'
import { redactPath } from '../utils/redactUserInput'
import { signLock } from '../utils/lockHmac'

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** Heartbeat write interval (ms) — holder rewrites lock with fresh heartbeat at this cadence */
export const HEARTBEAT_INTERVAL_MS = 5_000

/** Focus request polling interval (ms) */
export const POLL_INTERVAL_MS = 500

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

export interface LockHeartbeatHandle {
  /**
   * Stop polling this lock. Nothing writes the lock file after the call, and the promise
   * resolves once a write that was already running has landed. Wait for it before you
   * delete the file: a late rename would bring the file back.
   */
  stop(): Promise<void>
  /** Current epoch ms of the last successful heartbeat write (test introspection only) */
  lastHeartbeatAt(): number
}

export interface LockHeartbeatStartArgs {
  projectPath: string
  lockPath: string
  lockHash: string
  instanceId: string
}

export interface LockHeartbeatDeps {
  clock: Clock
  powerMonitor: PowerMonitorLike
  /** Read the current lock file. Used by the polling tick to detect ownership loss + focus requests. */
  readLockFile: (lockPath: string) => Promise<LockInfo | null>
  /** Called when the polling tick notices the lock was deleted or stolen */
  onOwnershipLost: (projectPath: string) => void
  /**
   * Optional hook called when a focus_request is detected on the lock file, before the flag
   * is cleared. ProjectLockService injects window focus + IPC broadcast here so that
   * LockHeartbeat stays free of Electron UI dependencies.
   */
  onFocusRequest?: (lockInfo: LockInfo, projectPath: string) => Promise<void>
}

export interface LockHeartbeatService {
  /** Start polling + heartbeat for a newly-acquired lock */
  start(args: LockHeartbeatStartArgs): LockHeartbeatHandle
  /** Refresh every active heartbeat immediately (called on powerMonitor resume) */
  refreshAll(): Promise<void>
  /** Stop everything (called from ProjectLockService.dispose) */
  disposeAll(): Promise<void>
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal types
// ─────────────────────────────────────────────────────────────────────────────

interface ActiveHeartbeat {
  args: LockHeartbeatStartArgs
  pollTimer: NodeJS.Timeout
  lastHeartbeatAt: number
  /** Set by stop() and disposeAll(): a tick still under way must not write or report anything */
  stopped: boolean
  /** Writes of the lock file that are running now */
  writes: Set<Promise<void>>
}

// ─────────────────────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────────────────────

export function createLockHeartbeat(deps: LockHeartbeatDeps): LockHeartbeatService {
  const active = new Map<string, ActiveHeartbeat>()
  let isSuspended = false
  let isDisposing = false

  deps.powerMonitor.on('suspend', () => {
    isSuspended = true
  })
  deps.powerMonitor.on('lock-screen', () => {
    isSuspended = true
  })
  deps.powerMonitor.on('resume', () => {
    void refreshAll()
  })
  deps.powerMonitor.on('unlock-screen', () => {
    void refreshAll()
  })

  /** Writes the lock file, unless the lock was stopped meanwhile. Resolves `true` once it is written. */
  async function commitLock(entry: ActiveHeartbeat, signed: LockInfo): Promise<boolean> {
    if (entry.stopped) return false
    const write = atomicWriteJSON(entry.args.lockPath, signed)
    entry.writes.add(write)
    try {
      await write
      return true
    } finally {
      entry.writes.delete(write)
    }
  }

  async function writeHeartbeat(entry: ActiveHeartbeat, lockInfo: LockInfo): Promise<boolean> {
    const updated: LockInfo = { ...lockInfo, lastHeartbeat: deps.clock.nowIso() }
    const signed: LockInfo = { ...updated, hmac: await signLock(updated) }
    try {
      return await commitLock(entry, signed)
    } catch (error) {
      const age =
        deps.clock.now() - new Date(lockInfo.lastHeartbeat ?? lockInfo.timestamp).getTime()
      logger.warn('LockHeartbeat: Heartbeat write failed', {
        projectPath: redactPath(entry.args.projectPath),
        heartbeatAgeMs: Number.isNaN(age) ? null : age,
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    }
  }

  async function handleFocusRequest(entry: ActiveHeartbeat, lockInfo: LockInfo): Promise<boolean> {
    const { projectPath, lockHash } = entry.args
    logger.info('LockHeartbeat: Handling focus request', {
      projectPath: redactPath(projectPath),
      lockHash,
      requesterPid: lockInfo.requester_pid
    })

    // Delegate window focus + IPC broadcast to the injected hook (ProjectLockService).
    // LockHeartbeat itself has no dependency on Electron UI APIs.
    if (deps.onFocusRequest) {
      await deps.onFocusRequest(lockInfo, projectPath)
    }

    const cleared: LockInfo = {
      ...lockInfo,
      focus_request: false,
      requester_pid: undefined,
      lastHeartbeat: deps.clock.nowIso()
    }
    const signedCleared: LockInfo = { ...cleared, hmac: await signLock(cleared) }
    try {
      return await commitLock(entry, signedCleared)
    } catch (error) {
      logger.warn('LockHeartbeat: Failed to clear focus request', {
        projectPath: redactPath(projectPath),
        error: error instanceof Error ? error.message : String(error)
      })
      return false
    }
  }

  /** No tick of this lock starts, writes or reports anything from here on. */
  function endPolling(entry: ActiveHeartbeat): void {
    entry.stopped = true
    clearInterval(entry.pollTimer)
    if (active.get(entry.args.projectPath) === entry) active.delete(entry.args.projectPath)
  }

  function loseOwnership(entry: ActiveHeartbeat): void {
    endPolling(entry)
    deps.onOwnershipLost(entry.args.projectPath)
  }

  function start(args: LockHeartbeatStartArgs): LockHeartbeatHandle {
    let ticking = false

    const timer = setInterval(async () => {
      if (isDisposing) return
      if (isSuspended) return
      if (ticking) return
      ticking = true
      try {
        const lockInfo = await deps.readLockFile(args.lockPath)
        if (entry.stopped) return
        if (!lockInfo) {
          logger.warn('LockHeartbeat: Lock file deleted, stopping polling', {
            projectPath: redactPath(args.projectPath),
            lockHash: args.lockHash
          })
          loseOwnership(entry)
          return
        }
        if (lockInfo.instanceId !== args.instanceId) {
          logger.warn('LockHeartbeat: Lock ownership lost', {
            projectPath: redactPath(args.projectPath),
            lockHash: args.lockHash,
            currentInstance: args.instanceId,
            lockInstance: lockInfo.instanceId
          })
          loseOwnership(entry)
          return
        }
        if (lockInfo.focus_request) {
          const ok = await handleFocusRequest(entry, lockInfo)
          if (ok) entry.lastHeartbeatAt = deps.clock.now()
          return
        }
        if (deps.clock.now() - entry.lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
          const ok = await writeHeartbeat(entry, lockInfo)
          if (ok) entry.lastHeartbeatAt = deps.clock.now()
        }
      } catch (err) {
        logger.debug('LockHeartbeat: Polling tick error', {
          projectPath: redactPath(args.projectPath),
          error: err instanceof Error ? err.message : String(err),
          errno: (err as NodeJS.ErrnoException).code
        })
      } finally {
        ticking = false
      }
    }, POLL_INTERVAL_MS)

    const entry: ActiveHeartbeat = {
      args,
      pollTimer: timer,
      lastHeartbeatAt: deps.clock.now(),
      stopped: false,
      writes: new Set()
    }
    active.set(args.projectPath, entry)

    return {
      async stop() {
        endPolling(entry)
        await Promise.allSettled(entry.writes)
      },
      lastHeartbeatAt: () => entry.lastHeartbeatAt
    }
  }

  async function refreshAll(): Promise<void> {
    isSuspended = false
    if (isDisposing) return
    for (const entry of active.values()) {
      const lockInfo = await deps.readLockFile(entry.args.lockPath)
      if (!lockInfo || lockInfo.instanceId !== entry.args.instanceId) continue
      const ok = await writeHeartbeat(entry, lockInfo)
      if (ok) entry.lastHeartbeatAt = deps.clock.now()
    }
  }

  async function disposeAll(): Promise<void> {
    isDisposing = true
    for (const entry of [...active.values()]) endPolling(entry)
  }

  return { start, refreshAll, disposeAll }
}
