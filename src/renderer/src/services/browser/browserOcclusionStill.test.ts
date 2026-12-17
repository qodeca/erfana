// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for the still picture behind an occluded browser page (#530 plan
 * slice 3, UAT 6, QG A1): hold on occlusion with the `occluder` holder,
 * release when it ends, publish `shown` / `failed`, and never act inside the
 * guard's notification.
 */
import { describe, expect, it, vi } from 'vitest'
import { createBrowserOcclusionStill, OCCLUSION_STILL_HOLDER, type OcclusionResultSource } from './browserOcclusionStill'

const TAB = 'browser-tab-1'
const OTHER = 'browser-tab-2'

/** A deferred answer to one `hold`. */
interface PendingHold {
  tabId: string
  resolve: (shown: boolean) => void
  reject: (error: unknown) => void
}

function makeSubject() {
  const holds: PendingHold[] = []
  const still = {
    hold: vi.fn(
      (tabId: string) =>
        new Promise<boolean>((resolve, reject) => {
          holds.push({ tabId, resolve, reject })
        })
    ),
    release: vi.fn()
  }
  let publish: (viewIds: ReadonlySet<string>) => void = () => {}
  const source: OcclusionResultSource = {
    subscribeOcclusion: (listener) => {
      publish = listener
      return () => {
        publish = () => {}
      }
    }
  }
  const subject = createBrowserOcclusionStill(still)
  const disconnect = subject.connect(source)
  const changes = vi.fn()
  subject.subscribe(changes)
  return { subject, still, holds, changes, disconnect, occlude: (...tabIds: string[]) => publish(new Set(tabIds)) }
}

/** Lets the subscriber's deferred reaction and settled holds run. */
const flush = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('browserOcclusionStill', () => {
  it('holds the page with the occluder holder when its view becomes occluded, after the guard’s call returns', async () => {
    const { subject, still, occlude } = makeSubject()

    occlude(TAB)
    expect(still.hold).not.toHaveBeenCalled()

    await flush()
    expect(still.hold).toHaveBeenCalledWith(TAB, OCCLUSION_STILL_HOLDER)
    expect(subject.stateOf(TAB)).toBe('pending')
  })

  it('publishes `shown` once the picture covers the page', async () => {
    const { subject, holds, changes, occlude } = makeSubject()
    occlude(TAB)
    await flush()
    expect(changes).not.toHaveBeenCalled()

    holds[0].resolve(true)
    await flush()
    expect(subject.stateOf(TAB)).toBe('shown')
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('publishes `failed` when no picture could be taken', async () => {
    const { subject, holds, changes, occlude } = makeSubject()
    occlude(TAB)
    await flush()

    holds[0].resolve(false)
    await flush()
    expect(subject.stateOf(TAB)).toBe('failed')
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('publishes `failed` when the hold rejects', async () => {
    const { subject, holds, occlude } = makeSubject()
    occlude(TAB)
    await flush()

    holds[0].reject(new Error('bridge gone'))
    await flush()
    expect(subject.stateOf(TAB)).toBe('failed')
  })

  it('releases the picture when the view is no longer occluded, and forgets its state', async () => {
    const { subject, still, holds, occlude } = makeSubject()
    occlude(TAB)
    await flush()
    holds[0].resolve(true)
    await flush()

    occlude()
    await flush()
    expect(still.release).toHaveBeenCalledWith(TAB, OCCLUSION_STILL_HOLDER)
    expect(subject.stateOf(TAB)).toBeNull()
  })

  it('ignores the answer of a hold that was released before it settled', async () => {
    const { subject, holds, changes, occlude } = makeSubject()
    occlude(TAB)
    await flush()
    occlude()
    await flush()

    holds[0].resolve(false)
    await flush()
    expect(subject.stateOf(TAB)).toBeNull()
    expect(changes).not.toHaveBeenCalled()
  })

  it('collapses an occlusion that ends and starts again in one tick into the one hold it already has', async () => {
    const { still, occlude } = makeSubject()
    occlude(TAB)
    await flush()

    occlude()
    occlude(TAB)
    await flush()
    expect(still.hold).toHaveBeenCalledTimes(1)
    expect(still.release).not.toHaveBeenCalled()
  })

  it('holds each occluded tab on its own and takes nothing for a view never occluded', async () => {
    const { still, occlude } = makeSubject()
    occlude(TAB, OTHER)
    await flush()
    expect(still.hold.mock.calls.map(([tabId]) => tabId)).toEqual([TAB, OTHER])

    occlude(OTHER)
    await flush()
    expect(still.release.mock.calls).toEqual([[TAB, OCCLUSION_STILL_HOLDER]])
  })

  it('releases every picture it holds on disconnect and hears nothing after', async () => {
    const { still, occlude, disconnect } = makeSubject()
    occlude(TAB)
    await flush()

    disconnect()
    expect(still.release).toHaveBeenCalledWith(TAB, OCCLUSION_STILL_HOLDER)
    occlude(OTHER)
    await flush()
    expect(still.hold).toHaveBeenCalledTimes(1)
  })
})
