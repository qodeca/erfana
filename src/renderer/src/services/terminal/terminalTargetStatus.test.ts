// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const gateway = vi.hoisted(() => ({ targetStatus: vi.fn() }))
vi.mock('../browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../utils/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { terminalTargetStatus } from './terminalTargetStatus'

describe('terminalTargetStatus (display only)', () => {
  beforeEach(() => {
    gateway.targetStatus.mockReset()
  })

  it('reads the display status, never the send-time read', async () => {
    gateway.targetStatus.mockResolvedValue({ kind: 'shell', process: 'zsh', fresh: true })
    await expect(terminalTargetStatus('terminal-1')).resolves.toEqual({ kind: 'shell', process: 'zsh', fresh: true })
    expect(gateway.targetStatus).toHaveBeenCalledExactlyOnceWith('terminal-1')
  })

  it('reads unknown when the read fails', async () => {
    gateway.targetStatus.mockRejectedValue(new Error('gone'))
    await expect(terminalTargetStatus('terminal-1')).resolves.toEqual({ kind: 'unknown', process: null, fresh: false })
  })
})
