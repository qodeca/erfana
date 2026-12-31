// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The console list child's answer (#723). `process.parentPort` is undefined here, so the import starts nothing. */
import { describe, expect, it, vi } from 'vitest'
import { answer } from './console-list.process'

describe('console-list.process', () => {
  it('answers with the pids on the console of the shell it was asked about', () => {
    const getConsoleProcessList = vi.fn(() => [7, 8])
    expect(answer(7, () => ({ getConsoleProcessList }))).toEqual({ pids: [7, 8] })
    expect(getConsoleProcessList).toHaveBeenCalledWith(7)
  })

  it.each([
    ['the console is gone', () => ({ getConsoleProcessList: () => { throw new Error('AttachConsole failed') } }), 'AttachConsole failed'],
    ['the addon does not load', () => { throw new Error('no addon') }, 'no addon']
  ])('answers with the reason when %s', (_name, load, reason) => {
    expect(answer(7, load)).toEqual({ error: reason })
  })

  it('with the installed addon, answers for a process that does not exist with the reason', () => {
    // Windows loads the addon and has no such console; elsewhere node-pty ships no such addon.
    const reason = process.platform === 'win32' ? 'AttachConsole failed' : 'Failed to load native module: conpty_console_list'
    expect(answer(0x7ffffff0)).toEqual({ error: expect.stringContaining(reason) })
  })
})
