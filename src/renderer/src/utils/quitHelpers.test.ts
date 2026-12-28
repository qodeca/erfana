// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for Quit Confirmation Helper Functions
 *
 * Tests checkQuitBlocked() and the busy-terminal question of the quit
 * confirmation feature.
 *
 * @see Issue #64 - quit confirmation feature
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BUSY_TERMINAL_QUESTION, checkQuitBlocked } from './quitHelpers'

// Mock switchHelpers
vi.mock('../components/ProjectTree/switchHelpers', () => ({
  checkHasDirtyEditors: vi.fn(),
  checkTerminalBusy: vi.fn()
}))

import { checkHasDirtyEditors, checkTerminalBusy } from '../components/ProjectTree/switchHelpers'

describe('quitHelpers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('checkQuitBlocked', () => {
    it('returns isBlocked=false when no dirty editors and no terminal activity', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(false)
      vi.mocked(checkTerminalBusy).mockResolvedValue(false)

      const result = await checkQuitBlocked()

      expect(result).toEqual({
        hasDirtyEditors: false,
        hasTerminalActivity: false,
        isBlocked: false
      })
    })

    it('returns isBlocked=true when dirty editors exist', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(true)
      vi.mocked(checkTerminalBusy).mockResolvedValue(false)

      const result = await checkQuitBlocked()

      expect(result).toEqual({
        hasDirtyEditors: true,
        hasTerminalActivity: false,
        isBlocked: true
      })
    })

    it('returns isBlocked=true when terminal activity exists', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(false)
      vi.mocked(checkTerminalBusy).mockResolvedValue(true)

      const result = await checkQuitBlocked()

      expect(result).toEqual({
        hasDirtyEditors: false,
        hasTerminalActivity: true,
        isBlocked: true
      })
    })

    it('returns isBlocked=true when both conditions exist', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(true)
      vi.mocked(checkTerminalBusy).mockResolvedValue(true)

      const result = await checkQuitBlocked()

      expect(result).toEqual({
        hasDirtyEditors: true,
        hasTerminalActivity: true,
        isBlocked: true
      })
    })

    it('correctly sets hasDirtyEditors flag', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(true)
      vi.mocked(checkTerminalBusy).mockResolvedValue(false)

      const result = await checkQuitBlocked()

      expect(result.hasDirtyEditors).toBe(true)
      expect(checkHasDirtyEditors).toHaveBeenCalledTimes(1)
    })

    it('correctly sets hasTerminalActivity flag', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(false)
      vi.mocked(checkTerminalBusy).mockResolvedValue(true)

      const result = await checkQuitBlocked()

      expect(result.hasTerminalActivity).toBe(true)
      expect(checkTerminalBusy).toHaveBeenCalledTimes(1)
    })

    it('passes RECENT_ACTIVITY_WINDOW constant to checkTerminalBusy', async () => {
      vi.mocked(checkHasDirtyEditors).mockResolvedValue(false)
      vi.mocked(checkTerminalBusy).mockResolvedValue(false)

      await checkQuitBlocked()

      // Should pass 20000ms constant from TERMINAL.RECENT_ACTIVITY_WINDOW
      expect(checkTerminalBusy).toHaveBeenCalledWith(20000)
    })
  })

  it('names what quitting stops when the terminal is busy', () => {
    expect(BUSY_TERMINAL_QUESTION).toEqual({
      title: 'Active terminal session',
      message: 'Terminal shows recent activity. Stop it and quit?'
    })
  })
})
