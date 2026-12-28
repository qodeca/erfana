// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A restart is handed to Electron only by the quit that follows it, never after the user chose to stay. */
import { beforeEach, expect, it, vi } from 'vitest'

const { relaunch } = vi.hoisted(() => ({ relaunch: vi.fn() }))
vi.mock('electron', () => ({ app: { relaunch } }))

import { cancelRelaunch, relaunchIfRequested, requestRelaunch } from './relaunchRequest'

beforeEach(() => {
  vi.clearAllMocks()
  cancelRelaunch()
})

it('a plain quit does not start the app again', () => {
  relaunchIfRequested()
  expect(relaunch).not.toHaveBeenCalled()
})

it('a request waits for the quit', () => {
  requestRelaunch()
  expect(relaunch).not.toHaveBeenCalled()
  relaunchIfRequested()
  expect(relaunch).toHaveBeenCalledOnce()
})

it('a cancelled request is forgotten', () => {
  requestRelaunch()
  cancelRelaunch()
  relaunchIfRequested()
  expect(relaunch).not.toHaveBeenCalled()
})
