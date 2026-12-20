// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for DocxConvertProcessAdapter — the utilityProcess lifecycle around DOCX
 * conversion. Mirrors GitStatusWorkerAdapter.test.ts: the utilityProcess is
 * mocked so the message contract, result handling, and the kill-on-timeout path
 * (the reason for isolation) are exercised without a real child.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { DOCX_EXPORT } from '../../../shared/constants'

const instances = vi.hoisted(() => {
  const arr: any[] = []
  return arr
})

vi.mock('electron', async () => {
  const { EventEmitter } = await import('events')
  class MockChild extends EventEmitter {
    postMessage = vi.fn()
    kill = vi.fn().mockReturnValue(true)
    pid: number | undefined = undefined
    constructor() {
      super()
      instances.push(this)
    }
  }
  return { utilityProcess: { fork: vi.fn(() => new MockChild()) } }
})

vi.mock('../LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { DOCX_CHILD_KILL_GRACE_MS, DocxConvertProcessAdapter } from './DocxConvertProcessAdapter'

type MockChildInstance = {
  postMessage: Mock
  kill: Mock
  pid: number | undefined
  emit: (event: string, ...args: unknown[]) => boolean
}

function lastChild(): MockChildInstance {
  return instances[instances.length - 1] as MockChildInstance
}

describe('DocxConvertProcessAdapter', () => {
  let adapter: DocxConvertProcessAdapter

  beforeEach(() => {
    instances.length = 0
    vi.clearAllMocks()
    adapter = new DocxConvertProcessAdapter()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('forks lazily and resolves with a Buffer when the child returns a result', async () => {
    const promise = adapter.convert('<p>x</p>')

    const child = lastChild()
    expect(child).toBeDefined()
    // The child received the convert request with an id and the html.
    const sent = child.postMessage.mock.calls[0][0] as { type: string; id: number; html: string }
    expect(sent.type).toBe('convert')
    expect(sent.html).toBe('<p>x</p>')

    child.emit('message', { type: 'result', id: sent.id, bytes: new Uint8Array([1, 2, 3]) })

    const buffer = await promise
    expect(Buffer.isBuffer(buffer)).toBe(true)
    expect(Array.from(buffer)).toEqual([1, 2, 3])
  })

  it('rejects when the child returns an error message', async () => {
    const promise = adapter.convert('<p>x</p>')
    const child = lastChild()
    const sent = child.postMessage.mock.calls[0][0] as { id: number }

    child.emit('message', { type: 'error', id: sent.id, error: 'conversion blew up' })

    await expect(promise).rejects.toThrow('conversion blew up')
  })

  it('kills the child and rejects on timeout (the reason for isolation)', async () => {
    vi.useFakeTimers()
    const promise = adapter.convert('<p>x</p>')
    const child = lastChild()

    // Nothing comes back; advance past the conversion timeout.
    vi.advanceTimersByTime(DOCX_EXPORT.CONVERSION_TIMEOUT_MS + 1)

    await expect(promise).rejects.toThrow('timed out')
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('reuses one child across calls, recreating after a kill', async () => {
    const p1 = adapter.convert('<p>a</p>')
    const first = lastChild()
    first.emit('message', {
      type: 'result',
      id: (first.postMessage.mock.calls[0][0] as { id: number }).id,
      bytes: new Uint8Array([1])
    })
    await p1
    expect(instances).toHaveLength(1)

    // Second call reuses the same child (no new fork).
    const p2 = adapter.convert('<p>b</p>')
    expect(instances).toHaveLength(1)
    first.emit('message', {
      type: 'result',
      id: (first.postMessage.mock.calls[1][0] as { id: number }).id,
      bytes: new Uint8Array([2])
    })
    await p2
  })

  describe('a killed child that exits after a new one was forked', () => {
    it('does not fail the new request or orphan the new child', async () => {
      vi.useFakeTimers()
      const timedOut = adapter.convert('<p>a</p>')
      const first = lastChild()
      vi.advanceTimersByTime(DOCX_EXPORT.CONVERSION_TIMEOUT_MS + 1)
      await expect(timedOut).rejects.toThrow('timed out')

      const retry = adapter.convert('<p>b</p>')
      const second = lastChild()
      expect(second).not.toBe(first)
      const settled = vi.fn()
      retry.then(settled, settled)

      // The killed child's exit arrives late, non-zero
      first.emit('exit', 15)
      await Promise.resolve()
      expect(settled).not.toHaveBeenCalled()

      // The second child still answers its request
      const sent = second.postMessage.mock.calls[0][0] as { id: number }
      second.emit('message', { type: 'result', id: sent.id, bytes: new Uint8Array([7]) })
      expect(Array.from(await retry)).toEqual([7])

      // ...and is still the one dispose() kills
      await adapter.dispose()
      expect(second.kill).toHaveBeenCalledTimes(1)
    })

    it('ignores a late answer from the killed child', async () => {
      vi.useFakeTimers()
      void adapter.convert('<p>a</p>').catch(() => undefined)
      const first = lastChild()
      vi.advanceTimersByTime(DOCX_EXPORT.CONVERSION_TIMEOUT_MS + 1)
      const retry = adapter.convert('<p>b</p>')
      const second = lastChild()
      const sent = second.postMessage.mock.calls[0][0] as { id: number }
      first.emit('message', { type: 'result', id: sent.id, bytes: new Uint8Array([1]) })
      second.emit('message', { type: 'result', id: sent.id, bytes: new Uint8Array([2]) })
      expect(Array.from(await retry)).toEqual([2])
    })

    it('still fails the requests of a child that crashes', async () => {
      const pending = adapter.convert('<p>a</p>')
      lastChild().emit('exit', 1)
      await expect(pending).rejects.toThrow('exited with code 1')
    })
  })

  // Electron 46: utilityProcess kill() sends SIGTERM only and no longer follows with SIGKILL.
  describe('kill escalation (a child that ignores kill)', () => {
    const PID = 424242
    let processKill: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      vi.useFakeTimers()
      processKill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    })

    afterEach(() => {
      processKill.mockRestore()
    })

    async function timeOut(): Promise<MockChildInstance> {
      const promise = adapter.convert('<p>x</p>')
      const child = lastChild()
      child.pid = PID
      // Exactly the timeout, so the grace period starts now
      vi.advanceTimersByTime(DOCX_EXPORT.CONVERSION_TIMEOUT_MS)
      await expect(promise).rejects.toThrow('timed out')
      expect(child.kill).toHaveBeenCalledTimes(1)
      return child
    }

    it('sends SIGKILL by pid when the child has not exited after the grace period', async () => {
      await timeOut()
      vi.advanceTimersByTime(DOCX_CHILD_KILL_GRACE_MS - 1)
      expect(processKill).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(processKill).toHaveBeenCalledExactlyOnceWith(PID, 'SIGKILL')
    })

    it('sends nothing more when the child exits after kill', async () => {
      const child = await timeOut()
      child.emit('exit', 0)
      vi.advanceTimersByTime(DOCX_CHILD_KILL_GRACE_MS * 2)
      expect(processKill).not.toHaveBeenCalled()
    })

    it('tolerates the child exiting just before SIGKILL (ESRCH)', async () => {
      processKill.mockImplementation(() => {
        throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
      })
      await timeOut()
      expect(() => vi.advanceTimersByTime(DOCX_CHILD_KILL_GRACE_MS)).not.toThrow()
    })

    it('has nothing to escalate for a child without a pid (never started, or already gone)', async () => {
      const promise = adapter.convert('<p>x</p>')
      vi.advanceTimersByTime(DOCX_EXPORT.CONVERSION_TIMEOUT_MS + 1)
      await expect(promise).rejects.toThrow('timed out')
      vi.advanceTimersByTime(DOCX_CHILD_KILL_GRACE_MS)
      expect(processKill).not.toHaveBeenCalled()
    })

    it('escalates on dispose too', async () => {
      void adapter.convert('<p>x</p>').catch(() => undefined)
      const child = lastChild()
      child.pid = PID
      await adapter.dispose()
      expect(child.kill).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(DOCX_CHILD_KILL_GRACE_MS)
      expect(processKill).toHaveBeenCalledExactlyOnceWith(PID, 'SIGKILL')
    })
  })
})
