// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import { hasShellEnded, showShellEnded } from './shellEnded'

const terminal = () => ({ options: {} as { disableStdin?: boolean }, write: vi.fn() })

describe('shellEnded', () => {
  it('says once that the shell ended, and stops taking keys', () => {
    const xterm = terminal()
    showShellEnded(xterm as unknown as Terminal)
    showShellEnded(xterm as unknown as Terminal)
    expect(xterm.write).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('The shell ended. Click "Restart terminal"'))
    expect(xterm.options.disableStdin).toBe(true)
    expect(hasShellEnded(xterm as unknown as Terminal)).toBe(true)
  })

  it('does not hold for another instance, such as the restarted one', () => {
    expect(hasShellEnded(terminal() as unknown as Terminal)).toBe(false)
    expect(hasShellEnded(null)).toBe(false)
  })
})
