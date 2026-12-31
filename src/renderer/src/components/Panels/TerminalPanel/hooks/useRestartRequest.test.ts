// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** A terminal replaced while the restart looks for a running program is left alone. */
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const risk = vi.hoisted(() => ({ settle: (_risk: null): void => {} }))
vi.mock('../restartGuard', () => ({
  getRestartRisk: () => new Promise((resolve) => { risk.settle = resolve }),
  buildRestartConfirm: vi.fn()
}))

import { useTerminalStore } from '../../../../stores/useTerminalStore'
import { useRestartRequest } from './useRestartRequest'

it.each([
  ['restarts the terminal it looked at', 'one', 1],
  ['does not restart another terminal that took its place', 'two', 0]
])('%s', async (_name, idAfter, restarts) => {
  let id = 'one'
  const restart = vi.fn(async () => {})
  const getTerminalId = () => id
  const { result } = renderHook(() => useRestartRequest({ getTerminalId, showConfirm: undefined, restart }))

  const pending = result.current()
  expect(useTerminalStore.getState().isCheckingRestart).toBe(true)
  id = idAfter
  await act(async () => {
    risk.settle(null)
    await pending
  })

  expect(restart).toHaveBeenCalledTimes(restarts)
  expect(useTerminalStore.getState().isCheckingRestart).toBe(false)
})
