// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The life of the console list child (#723): one answer, a bounded wait, and never a child left behind. */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

interface MockChild {
  postMessage: Mock
  kill: Mock
  emit: (event: string, ...args: unknown[]) => boolean
}

const children = vi.hoisted(() => [] as unknown[])

vi.mock('electron', async () => {
  const { EventEmitter } = await import('events')
  class Child extends EventEmitter {
    postMessage = vi.fn()
    // A real child emits `exit` once it was ended.
    kill = vi.fn(() => this.emit('exit', 0))
    constructor() {
      super()
      children.push(this)
    }
  }
  return { utilityProcess: { fork: vi.fn((..._args: unknown[]) => new Child()) } }
})

import { utilityProcess } from 'electron'
import { CONSOLE_LIST_TIMEOUT_MS, readConsoleProcessList } from './consoleProcessList'

const child = (): MockChild => children.at(-1) as MockChild

describe('readConsoleProcessList', () => {
  beforeEach(() => {
    children.length = 0
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks one child about the shell and answers with its pids', async () => {
    const pending = readConsoleProcessList(1234)
    // The file name electron.vite.config.ts builds the child under.
    expect(vi.mocked(utilityProcess.fork).mock.lastCall?.[0].replace(/\\/g, '/')).toMatch(/\/process\/console-list\.process\.js$/)
    expect(child().postMessage).toHaveBeenCalledWith({ shellPid: 1234 })
    child().emit('message', { pids: [1234, 5678] })
    await expect(pending).resolves.toEqual([1234, 5678])
    expect(children).toHaveLength(1)
    expect(child().kill).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['an error answer', { error: 'AttachConsole failed' }, 'AttachConsole failed'],
    ['an answer without a list', { pids: 'none' }, 'No console process list'],
    ['an empty answer', undefined, 'No console process list'],
    ['an empty list, how Windows reports a failed read', { pids: [] }, 'No console process list'],
    ['a list without the shell', { pids: [5] }, 'No console process list']
  ])('rejects on %s and ends the child', async (_name, message, reason) => {
    const pending = readConsoleProcessList(1)
    const rejected = expect(pending).rejects.toThrow(reason)
    child().emit('message', message)
    await rejected
    expect(child().kill).toHaveBeenCalledTimes(1)
  })

  it('rejects when the child ends before it answers', async () => {
    const rejected = expect(readConsoleProcessList(1)).rejects.toThrow('exited with code 3')
    child().emit('exit', 3)
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects when the child fails, and a second failure throws nothing', async () => {
    const rejected = expect(readConsoleProcessList(1)).rejects.toThrow('Console list process failed')
    child().emit('error', 'FatalError')
    await rejected
    expect(child().emit('error', 'FatalError')).toBe(true)
  })

  it('ends a child that starts only after the wait is over', async () => {
    const pending = readConsoleProcessList(1)
    const rejected = expect(pending).rejects.toThrow('timed out')
    child().kill.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(CONSOLE_LIST_TIMEOUT_MS)
    await rejected
    expect(child().kill).toHaveBeenCalledTimes(1)
    child().emit('spawn')
    expect(child().kill).toHaveBeenCalledTimes(2)
  })

  it('gives up and ends the child when no answer comes in time', async () => {
    const rejected = expect(readConsoleProcessList(1)).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(CONSOLE_LIST_TIMEOUT_MS - 1)
    expect(child().kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await rejected
    expect(child().kill).toHaveBeenCalledTimes(1)
  })
})
