// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { realpath } = vi.hoisted(() => ({
  realpath: vi.fn<(path: string) => Promise<string>>()
}))
vi.mock('fs/promises', () => ({ realpath }))

import { ProjectPathChecker } from './ProjectPathChecker'

/** The volume of `/Volumes/Drive/p` on macOS */
const DRIVE = '/Volumes/Drive'
const PROJECT = `${DRIVE}/p`

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code })
}

describe('ProjectPathChecker', () => {
  let checker: ProjectPathChecker

  beforeEach(() => {
    vi.useFakeTimers()
    realpath.mockReset()
    checker = new ProjectPathChecker('darwin')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('answers with the real path', async () => {
    realpath.mockResolvedValue('/real')
    expect(await checker.check('/link', 100)).toEqual({ status: 'found', realPath: '/real' })
  })

  it.each([
    ['ENOENT', 'gone'],
    ['ENOTDIR', 'gone'],
    ['EACCES', 'unknown'],
    ['EIO', 'unknown']
  ])('reads %s as %s', async (code, status) => {
    realpath.mockImplementation(async (path) => {
      if (path === '/p') throw errno(code)
      return path
    })
    expect(await checker.check('/p', 100)).toEqual({ status })
  })

  it('reads a missing folder on a mounted drive as gone', async () => {
    realpath.mockImplementation(async (path) => {
      if (path === PROJECT) throw errno('ENOENT')
      return path
    })
    expect(await checker.check(PROJECT, 100)).toEqual({ status: 'gone' })
    expect(realpath.mock.calls.map(([path]) => path)).toEqual([PROJECT, DRIVE])
  })

  it.each(['ENOENT', 'ENOTDIR', 'EACCES'])(
    'reads a missing folder as unknown when its drive answers %s',
    async (driveCode) => {
      realpath.mockImplementation(async (path) => {
        throw errno(path === PROJECT ? 'ENOENT' : driveCode)
      })
      expect(await checker.check(PROJECT, 100)).toEqual({ status: 'unknown' })
    }
  )

  it('waits for path and drive together no longer than the time limit', async () => {
    realpath.mockImplementation((path) =>
      path === PROJECT
        ? new Promise((_resolve, reject) => setTimeout(() => reject(errno('ENOENT')), 60))
        : new Promise(() => {})
    )
    const answered = vi.fn()
    void checker.check(PROJECT, 100).then(answered)

    await vi.advanceTimersByTimeAsync(99)
    expect(answered).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(answered).toHaveBeenCalledWith({ status: 'unknown' })
  })

  it('does not ask for the drive when nobody waits any more', async () => {
    let fail: (error: Error) => void = () => {}
    realpath.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)))
    const check = checker.check(PROJECT, 100)
    await vi.advanceTimersByTimeAsync(100)
    expect(await check).toEqual({ status: 'unknown' })

    fail(errno('ENOENT'))
    await vi.advanceTimersByTimeAsync(0)
    expect(realpath).toHaveBeenCalledTimes(1)
  })

  it('keeps the slot while it asks for the drive', async () => {
    realpath.mockImplementation((path) =>
      path.endsWith('/p') ? Promise.reject(errno('ENOENT')) : new Promise(() => {})
    )
    const checks = ['/Volumes/A/p', '/Volumes/B/p', '/Volumes/C/p'].map((path) => checker.check(path, 100))
    await vi.advanceTimersByTimeAsync(100)
    await Promise.all(checks)
    expect(realpath.mock.calls.map(([path]) => path)).not.toContain('/Volumes/C/p')
  })

  it('reads an error without a code as unknown', async () => {
    realpath.mockRejectedValue(new Error('odd'))
    expect(await checker.check('/p', 100)).toEqual({ status: 'unknown' })
  })

  it('stops waiting exactly at the time limit', async () => {
    realpath.mockReturnValue(new Promise(() => {}))
    const answered = vi.fn()
    void checker.check('/p', 100).then(answered)

    await vi.advanceTimersByTimeAsync(99)
    expect(answered).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(answered).toHaveBeenCalledWith({ status: 'unknown' })
  })

  it('gives a slot back only when the hung call ends, and skips checks nobody waits for', async () => {
    const ends: Array<(path: string) => void> = []
    realpath.mockImplementation(() => new Promise((resolve) => ends.push(resolve)))
    const checks = ['/1', '/2', '/late'].map((path) => checker.check(path, 100))
    await vi.advanceTimersByTimeAsync(100)
    await Promise.all(checks)
    expect(realpath).toHaveBeenCalledTimes(2)

    realpath.mockResolvedValue('/next')
    const next = checker.check('/next', 100)
    await vi.advanceTimersByTimeAsync(0)
    expect(realpath).toHaveBeenCalledTimes(2)

    ends[0]('/1')
    expect(await next).toEqual({ status: 'found', realPath: '/next' })
    expect(realpath.mock.calls.map(([path]) => path)).toEqual(['/1', '/2', '/next'])
  })
})
