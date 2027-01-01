// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Runs tasks one at a time per key; different keys never wait for each other. */
export class KeyedAsyncLock {
  private readonly tails = new Map<string, Promise<void>>()
  private readonly counts = new Map<string, number>()

  /**
   * Run `task` once every earlier task for `key` has settled. A task that
   * throws releases the lock like one that returns.
   */
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    return this.runAll([key], task)
  }

  /**
   * Run `task` holding every key in `keys` (a repeated key counts once): once
   * every earlier task on any of them has settled. The task joins all the
   * queues in one synchronous step, so it waits only for tasks that joined
   * before it – which rules out a deadlock.
   */
  async runAll<T>(keys: readonly string[], task: () => Promise<T>): Promise<T> {
    const held = [...new Set(keys)]
    let release!: () => void
    const done = new Promise<void>(resolve => {
      release = resolve
    })
    const previous = held.map(key => {
      const before = this.tails.get(key) ?? Promise.resolve()
      this.tails.set(key, before.then(() => done))
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1)
      return before
    })
    try {
      await Promise.all(previous)
      return await task()
    } finally {
      release()
      for (const key of held) this.leave(key)
    }
  }

  /** Tasks running or waiting for `key` (0 when it is free). */
  queued(key: string): number {
    return this.counts.get(key) ?? 0
  }

  private leave(key: string): void {
    // Set by runAll for this very task, so present until its own decrement
    const left = this.counts.get(key)! - 1
    if (left === 0) {
      this.counts.delete(key)
      this.tails.delete(key)
    } else {
      this.counts.set(key, left)
    }
  }
}
