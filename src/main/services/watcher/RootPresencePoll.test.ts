// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** When a project folder counts as gone (DT-006): two misses in a row, and never a false alarm. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { check } = vi.hoisted(() => ({ check: vi.fn() }))
vi.mock('../ProjectPathChecker', () => ({
  ProjectPathChecker: class {
    check = check
  }
}))

import { RootPresencePoll } from './RootPresencePoll'

/** The time between two looks, from the module's contract */
const INTERVAL_MS = 5_000

type Status = 'found' | 'gone' | 'unknown'

describe('RootPresencePoll', () => {
  const onGone = vi.fn()
  let poll: RootPresencePoll

  beforeEach(() => {
    vi.useFakeTimers()
    check.mockReset()
    onGone.mockReset()
    poll = new RootPresencePoll(() => ['/p'], onGone)
  })
  afterEach(() => {
    poll.stop()
    vi.useRealTimers()
  })

  /** Starts the poll and lets it look once per answer. */
  async function lookAt(...answers: Status[]): Promise<void> {
    for (const status of answers) check.mockResolvedValueOnce({ status })
    check.mockResolvedValue({ status: answers.at(-1) })
    poll.start()
    await vi.advanceTimersByTimeAsync((answers.length - 1) * INTERVAL_MS)
    expect(check).toHaveBeenCalledTimes(answers.length)
  }

  it('reports a folder after two misses in a row', async () => {
    await lookAt('found', 'gone')
    expect(onGone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    expect(onGone).toHaveBeenCalledExactlyOnceWith('/p')
  })

  it('reports one loss once, also when the drive goes away after it', async () => {
    await lookAt('found', 'gone', 'gone', 'gone', 'unknown', 'gone', 'gone')
    expect(onGone).toHaveBeenCalledOnce()
  })

  it('reports again after the folder was back', async () => {
    await lookAt('found', 'gone', 'gone', 'found', 'gone', 'gone')
    expect(onGone).toHaveBeenCalledTimes(2)
  })

  it.each<[string, Status[]]>([
    ['a folder that is replaced between two looks', ['found', 'gone', 'found', 'gone', 'found']],
    ['a drive that is not there', ['found', 'unknown', 'unknown', 'unknown']],
    ['a miss, an unclear answer and a miss', ['found', 'gone', 'unknown', 'gone', 'found']],
    ['a folder that was never seen', ['gone', 'gone', 'gone']]
  ])('raises no alarm for %s', async (_what, answers) => {
    await lookAt(...answers)
    expect(onGone).not.toHaveBeenCalled()
  })

  it('starts no second look while one is still waiting for its answer', async () => {
    check.mockReturnValue(new Promise(() => {}))
    poll.start()
    await vi.advanceTimersByTimeAsync(3 * INTERVAL_MS)
    expect(check).toHaveBeenCalledOnce()
  })

  it('ignores an answer that comes after the stop', async () => {
    await lookAt('found', 'gone')
    let answer: (value: { status: Status }) => void = () => {}
    check.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    poll.stop()
    answer({ status: 'gone' })
    await vi.advanceTimersByTimeAsync(3 * INTERVAL_MS)

    expect(onGone).not.toHaveBeenCalled()
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('does not count a folder as seen by an answer from before a stop and a new start', async () => {
    let answer: (value: { status: Status }) => void = () => {}
    check.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    poll.start()
    poll.stop()

    check.mockResolvedValue({ status: 'gone' })
    poll.start()
    answer({ status: 'found' })
    await vi.advanceTimersByTimeAsync(4 * INTERVAL_MS)

    expect(check.mock.calls.length).toBeGreaterThan(3)
    expect(onGone).not.toHaveBeenCalled()
  })
})
