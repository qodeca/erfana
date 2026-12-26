// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForegroundRead } from '../terminalForegroundRead'
import { PromptSender, type PromptTerminals } from './promptSend'
import { CONPTY_FIRST_PIECE_BYTES, ENTER_MIN_QUIET_MS, ENTER_MIN_QUIET_MS_CONPTY_LONG_PASTE } from '../../../shared/terminal/inputSettle'

const logger = vi.hoisted(() => ({ trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }))
vi.mock('../LoggingService', () => ({ logger }))

const OWNER = 7
const ID = 'terminal-1'
const PASTE = (text: string): string => `\x1b[200~${text}\x1b[201~`

/** A terminal whose foreground reads come from `reads`, one per call (the last one repeats). */
function terminals(reads: Array<ForegroundRead | null>, overrides: Partial<PromptTerminals> = {}) {
  const written: string[] = []
  let call = 0
  const t: PromptTerminals = {
    getOwner: vi.fn(() => OWNER),
    getForegroundAtSend: vi.fn(async () => reads[Math.min(call++, reads.length - 1)]),
    isStartingUp: vi.fn(() => false),
    write: vi.fn((_id: string, data: string) => {
      written.push(data)
      return true
    }),
    lastOutputAt: vi.fn(() => undefined),
    ...overrides
  }
  return { t, written }
}

const NODE: ForegroundRead = { kind: 'program', name: 'node' }
const settled = vi.fn(async () => 'settled' as const)

describe('PromptSender (#530 slice 4, QG A13)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('asks the settle rule for the ConPTY long-paste quiet time only for a long paste on Windows', async () => {
    const long = 'x'.repeat(CONPTY_FIRST_PIECE_BYTES + 1)
    for (const [platform, text, quiet] of [
      ['win32', long, ENTER_MIN_QUIET_MS_CONPTY_LONG_PASTE],
      // 6,000 characters of 3 bytes: ConPTY's rate is per KiB, 18 of them at 200 ms (#692)
      ['win32', '字'.repeat(6000), 3600],
      ['win32', 'Explain this', ENTER_MIN_QUIET_MS],
      ['darwin', long, ENTER_MIN_QUIET_MS]
    ] as const) {
      settled.mockClear()
      const { t } = terminals([NODE])
      await new PromptSender(t, { settle: settled, platform: () => platform }).send(OWNER, { terminalId: ID, text, submit: true })
      expect(settled).toHaveBeenCalledWith(expect.any(Function), expect.any(Number), quiet)
    }
  })

  it('reads the foreground before the paste and again before Enter, then sends', async () => {
    const { t, written } = terminals([NODE])
    const result = await new PromptSender(t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'Explain\nthis', submit: true })
    expect(result).toEqual({ outcome: 'sent', process: 'node' })
    expect(written).toEqual([PASTE('Explain\rthis'), '\r'])
    expect(t.getForegroundAtSend).toHaveBeenCalledTimes(2)
    expect(settled).toHaveBeenCalledOnce()
  })

  it('strips control characters from the paste, so the text cannot end the paste itself', async () => {
    const { t, written } = terminals([NODE])
    await new PromptSender(t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'a\x1b[201~b\x07', submit: false })
    expect(written).toEqual([PASTE('a[201~b')])
  })

  it('sends to a wrapper and an unknown foreground (SEC-2 accepted)', async () => {
    for (const read of [{ kind: 'program', name: 'tmux' } as const, { kind: 'unknown', fresh: true } as const]) {
      const { t, written } = terminals([read])
      expect((await new PromptSender(t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('sent')
      expect(written).toHaveLength(2)
    }
  })

  it('refuses a bare shell with nothing written, and logs the read without the prompt', async () => {
    const { t, written } = terminals([{ kind: 'shell', name: 'zsh' }], { isStartingUp: vi.fn(() => true) })
    const result = await new PromptSender(t, { settle: settled, platform: () => 'darwin' }).send(OWNER, { terminalId: ID, text: 'secret words', submit: true })
    expect(result).toEqual({ outcome: 'refusedShell', process: 'zsh' })
    expect(written).toEqual([])
    expect(logger.info).toHaveBeenCalledWith('Prompt refused', { kind: 'shell', process: 'zsh', startingUp: true, platform: 'darwin' })
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('secret words')
  })

  it('answers noTerminal for an unknown id, another window\'s terminal, or one that closed during the read', async () => {
    const gone = terminals([null])
    expect((await new PromptSender(gone.t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('noTerminal')
    const foreign = terminals([NODE], { getOwner: vi.fn(() => 99) })
    expect((await new PromptSender(foreign.t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('noTerminal')
    expect(foreign.t.getForegroundAtSend).not.toHaveBeenCalled()
    const owners = [OWNER, undefined]
    const closed = terminals([NODE], { getOwner: vi.fn(() => owners.shift()) })
    expect((await new PromptSender(closed.t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('noTerminal')
    expect(gone.written.concat(foreign.written, closed.written)).toEqual([])
  })

  it('holds Enter back when the foreground changed between the paste and Enter: pastedEnterFailed, never "not sent"', async () => {
    for (const after of [{ kind: 'shell', name: 'zsh' } as const, { kind: 'program', name: 'vim' } as const, null]) {
      const { t, written } = terminals([NODE, after])
      const result = await new PromptSender(t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })
      expect(result).toEqual({ outcome: 'pastedEnterFailed', process: 'node' })
      expect(written).toEqual([PASTE('x')])
    }
  })

  it('answers pastedEnterFailed when the Enter write fails, and failed when the paste write fails', async () => {
    const writes = [true, false]
    const enter = terminals([NODE], { write: vi.fn(() => writes.shift() ?? false) })
    expect((await new PromptSender(enter.t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('pastedEnterFailed')
    const paste = terminals([NODE], { write: vi.fn(() => false) })
    expect((await new PromptSender(paste.t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).outcome).toBe('failed')
    expect(settled).not.toHaveBeenCalledTimes(2)
  })

  it('pastes without Enter when submit is false, and fails a prompt with nothing left after stripping', async () => {
    const { t, written } = terminals([NODE])
    const sender = new PromptSender(t, { settle: settled })
    expect((await sender.send(OWNER, { terminalId: ID, text: 'x', submit: false })).outcome).toBe('sent')
    expect(await sender.send(OWNER, { terminalId: ID, text: '\x1b\x07 ', submit: true })).toEqual({ outcome: 'failed', process: 'node' })
    expect(written).toEqual([PASTE('x')])
    expect(settled).not.toHaveBeenCalled()
  })

  it('answers failed, never rejects, when a read throws', async () => {
    const { t } = terminals([NODE], { getForegroundAtSend: vi.fn(async () => Promise.reject(new Error('boom'))) })
    expect(await new PromptSender(t, { settle: settled }).send(OWNER, { terminalId: ID, text: 'x', submit: true })).toEqual({ outcome: 'failed', process: null })
  })

  it('keeps one terminal\'s sends in order: the second paste waits for the first Enter (#449)', async () => {
    const { t, written } = terminals([NODE])
    let release: () => void = () => undefined
    const settle = vi.fn(() => new Promise<'settled'>((resolve) => (release = () => resolve('settled'))))
    const sender = new PromptSender(t, { settle })
    const first = sender.send(OWNER, { terminalId: ID, text: 'one', submit: true })
    const second = sender.send(OWNER, { terminalId: ID, text: 'two', submit: true })
    await vi.waitFor(() => expect(written).toEqual([PASTE('one')]))
    release()
    await first
    await vi.waitFor(() => expect(written).toEqual([PASTE('one'), '\r', PASTE('two')]))
    release()
    await second
    expect(written).toEqual([PASTE('one'), '\r', PASTE('two'), '\r'])
  })

  it('waits on the terminal\'s own output for Enter (real settle rule, fake timers)', async () => {
    vi.useFakeTimers()
    try {
      const { t, written } = terminals([NODE])
      const sender = new PromptSender(t)
      const pending = sender.send(OWNER, { terminalId: ID, text: 'x', submit: true })
      await vi.advanceTimersByTimeAsync(2_900)
      expect(written).toEqual([PASTE('x')])
      await vi.advanceTimersByTimeAsync(200)
      expect(await pending).toEqual({ outcome: 'sent', process: 'node' })
      expect(written).toEqual([PASTE('x'), '\r'])
    } finally {
      vi.useRealTimers()
    }
  })
})
