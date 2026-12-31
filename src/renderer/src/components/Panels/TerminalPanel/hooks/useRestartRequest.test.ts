// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** What a restart does when its terminal changes while it looks for a running program. */
import type { Terminal } from '@xterm/xterm'
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const risk = vi.hoisted(() => ({ settle: (_risk: 'process' | null): void => {} }))
vi.mock('../restartGuard', () => ({
  getRestartRisk: () => new Promise((resolve) => { risk.settle = resolve }),
  buildRestartConfirm: vi.fn()
}))

import { useTerminalStore } from '../../../../stores/useTerminalStore'
import { showShellEnded } from '../shellEnded'
import { useRestartRequest } from './useRestartRequest'

it.each([
  ['restarts the terminal it looked at', 'one', false, null, 1],
  ['does not restart another terminal that took its place', 'two', false, null, 0],
  ['does not restart a terminal that is being replaced', null, false, null, 0],
  ['restarts a terminal whose shell ended meanwhile: the click is not lost', 'one', true, null, 1],
  ['does not ask about a program that ended with its shell', 'one', true, 'process', 1]
] as const)('%s', async (_name, idAfter, endedAfter, found, restarts) => {
  const terminalIdRef = { current: 'one' as string | null }
  const xterm = { options: {}, write: vi.fn() } as unknown as Terminal
  const showConfirm = vi.fn(async () => false)
  const restart = vi.fn(async () => {})
  const { result } = renderHook(() => useRestartRequest({ terminalIdRef, xtermRef: { current: xterm }, showConfirm, restart }))

  const pending = result.current()
  expect(useTerminalStore.getState().isCheckingRestart).toBe(true)
  terminalIdRef.current = idAfter
  if (endedAfter) showShellEnded(xterm)
  await act(async () => {
    risk.settle(found)
    await pending
  })

  expect(restart).toHaveBeenCalledTimes(restarts)
  expect(showConfirm).not.toHaveBeenCalled()
  expect(useTerminalStore.getState().isCheckingRestart).toBe(false)
})
