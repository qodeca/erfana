// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `terminal:sendPrompt` (#530 slice 4, QG A13): the sender gate runs before
 * the payload is parsed, the payload is strict and bounded, a terminal of
 * another window answers like no terminal, and the guard, paste and Enter run
 * in main against the real `PromptSender` (the settle wait stubbed).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import type { ProjectSession } from '../services/session/ProjectSession'
import type { ForegroundRead } from '../services/terminalForegroundRead'

type Listener = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Listener>()

vi.mock('./registry', () => ({
  registerHandle: (channel: string, listener: Listener) => handlers.set(channel, listener),
  registerOn: () => undefined
}))
vi.mock('electron', () => ({ webContents: { fromId: () => null } }))

const trust = vi.hoisted(() => ({ trusted: true }))
vi.mock('./senderValidation', () => ({ isTrustedSender: () => trust.trusted }))
vi.mock('../../shared/terminal/inputSettle', async (original) => ({
  ...(await original<typeof import('../../shared/terminal/inputSettle')>()),
  waitForInputToSettle: async () => 'settled'
}))

class FakeTerminals extends EventEmitter {
  owners = new Map<string, number>([['terminal-1', 11]])
  foreground: ForegroundRead | null = { kind: 'program', name: 'node' }
  written: string[] = []
  getOwner = vi.fn((id: string) => this.owners.get(id))
  getForegroundAtSend = vi.fn(async () => this.foreground)
  isStartingUp = vi.fn(() => false)
  lastOutputAt = vi.fn(() => undefined)
  write = vi.fn((_id: string, data: string) => {
    this.written.push(data)
    return true
  })
  listTerminals = vi.fn(() => [])
}
const terminals = new FakeTerminals()
vi.mock('../services/TerminalService', () => ({ terminalService: terminals }))
vi.mock('../services/LoggingService', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))

const OWNER = 11
const send = (payload: unknown, sender = OWNER): Promise<unknown> =>
  Promise.resolve(handlers.get('terminal:sendPrompt')!({ sender: { id: sender } }, payload))
const request = { terminalId: 'terminal-1', text: 'Explain this', submit: true }

describe('terminal:sendPrompt', () => {
  beforeAll(async () => {
    const { registerTerminalHandlers } = await import('./terminal-handlers')
    const session = { current: () => null, require: () => null, onChange: () => () => undefined } as unknown as ProjectSession
    registerTerminalHandlers(session)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    trust.trusted = true
    terminals.foreground = { kind: 'program', name: 'node' }
    terminals.written = []
  })

  it('pastes and presses Enter for the owner\'s terminal with a program in front', async () => {
    expect(await send(request)).toEqual({ outcome: 'sent', process: 'node' })
    expect(terminals.written).toEqual(['\x1b[200~Explain this\x1b[201~', '\r'])
    expect(terminals.getForegroundAtSend).toHaveBeenCalledTimes(2)
  })

  it('refuses an untrusted sender before it reads the payload or the terminal', async () => {
    trust.trusted = false
    expect(await send(request)).toEqual({ outcome: 'failed', process: null })
    expect(terminals.getOwner).not.toHaveBeenCalled()
    expect(terminals.write).not.toHaveBeenCalled()
  })

  it('answers a terminal of another window like no terminal, and reads nothing', async () => {
    expect(await send(request, 22)).toEqual({ outcome: 'noTerminal', process: null })
    expect(terminals.getForegroundAtSend).not.toHaveBeenCalled()
    expect(terminals.write).not.toHaveBeenCalled()
  })

  it('refuses a bare shell with nothing written', async () => {
    terminals.foreground = { kind: 'shell', name: 'zsh' }
    expect(await send(request)).toEqual({ outcome: 'refusedShell', process: 'zsh' })
    expect(terminals.write).not.toHaveBeenCalled()
  })

  it.each([
    ['an extra field', { ...request, sendAnyway: true }],
    ['no submit flag', { terminalId: 'terminal-1', text: 'x' }],
    ['empty text', { ...request, text: '' }],
    ['text over the write limit', { ...request, text: 'x'.repeat(1_048_577) }],
    ['a malformed id', { ...request, terminalId: 'bash' }],
    ['no payload', undefined]
  ])('refuses %s with nothing written', async (_name, payload) => {
    expect(await send(payload)).toEqual({ outcome: 'failed', process: null })
    expect(terminals.write).not.toHaveBeenCalled()
  })

  it('accepts text at the write limit', async () => {
    expect(await send({ ...request, text: 'x'.repeat(1_048_576), submit: false })).toEqual({ outcome: 'sent', process: 'node' })
  })
})
