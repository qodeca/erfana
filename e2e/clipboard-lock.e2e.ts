// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The clipboard lease (e2e/fixtures/clipboardLock.ts): two clipboard tests
 * never overlap, on any worker, and a test that asks for it really holds it.
 *
 * Without it, `describe.serial` ordered the clipboard rows of one file only;
 * on Linux CI the panel matrix cleared the board between the overlay matrix's
 * export and its read-back (`image-export.overlay-matrix.e2e.ts:176`, run
 * 49550783008). Launches no app.
 */
import { test as plainTest, expect } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { acquireClipboardLock, CLIPBOARD_LOCK_DIR } from './fixtures/clipboardLock'
import { acquireOsFocusLock, OS_FOCUS_LOCK_POLL_MS } from './fixtures/osFocusLock'
import { test as appTest, CLIPBOARD_TAG } from './fixtures/index'
import { E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'

/** Resolves when `p` settles; `settled()` says whether it has. */
function track<T>(p: Promise<T>): { promise: Promise<T>; settled: () => boolean } {
  let done = false
  const promise = p.finally(() => {
    done = true
  })
  return { promise, settled: () => done }
}

/** Lease files in `dir` held by this process. */
function ownLeases(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((n) => n.startsWith('exclusive.') && n.includes(`.${process.pid}.`))
}

plainTest.describe('clipboard lease', () => {
  let dir: string

  plainTest.beforeEach(async () => {
    await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })
    dir = await fs.promises.mkdtemp(path.join(E2E_TEMP_DIR, 'clipboard-lock-'))
  })

  plainTest.afterEach(async () => {
    await removeDirWithRetry(dir)
  })

  plainTest('should hold a second clipboard test until the first releases the board', async () => {
    const first = await acquireClipboardLock({ dir })
    const second = track(acquireClipboardLock({ dir }))

    // Three of the lock's own polls with the second still waiting: it has
    // looked again and is still refused, not merely not yet scheduled.
    let unsettledReads = 0
    await expect
      .poll(() => (second.settled() ? -1 : ++unsettledReads), {
        message: 'the second clipboard lease stays pending while the first is held',
        intervals: [OS_FOCUS_LOCK_POLL_MS],
        timeout: 20 * OS_FOCUS_LOCK_POLL_MS
      })
      .toBeGreaterThanOrEqual(3)

    first.release()
    const lease = await second.promise
    expect(lease.mode).toBe('exclusive')
    lease.release()
    expect(fs.readdirSync(dir).filter((n) => !n.startsWith('mutex'))).toEqual([])
  })

  plainTest('should fail naming the clipboard lock and its holder when the board is never released', async () => {
    const holder = await acquireClipboardLock({ dir })
    await expect(acquireClipboardLock({ dir, waitMs: 300 })).rejects.toThrow(
      new RegExp(`^clipboard lock: no exclusive lease within 300 ms \\(holders: exclusive pid ${process.pid};`)
    )
    holder.release()
  })

  plainTest('should not wait on the OS-focus lock: an exclusive focus holder leaves the board free', async () => {
    const focusDir = `${dir}-focus`
    const focus = await acquireOsFocusLock('exclusive', { dir: focusDir })
    try {
      const lease = await acquireClipboardLock({ dir, waitMs: 5_000 })
      lease.release()
    } finally {
      focus.release()
      await removeDirWithRetry(focusDir)
    }
  })
})

appTest.describe('clipboard lease – fixture wiring', () => {
  appTest.describe('needsClipboard', () => {
    appTest.use({ needsClipboard: true })

    appTest('should hold the lease for the whole test', async ({ clipboardLock }) => {
      expect(clipboardLock).toBe(true)
      expect(ownLeases(CLIPBOARD_LOCK_DIR)).toHaveLength(1)
    })
  })

  appTest('should hold the lease for a test tagged @clipboard', { tag: CLIPBOARD_TAG }, async ({ clipboardLock }) => {
    expect(clipboardLock).toBe(true)
    expect(ownLeases(CLIPBOARD_LOCK_DIR)).toHaveLength(1)
  })

  appTest('should take nothing for a test that does not use the clipboard', async ({ clipboardLock }) => {
    expect(clipboardLock).toBe(false)
    expect(ownLeases(CLIPBOARD_LOCK_DIR)).toHaveLength(0)
  })
})
