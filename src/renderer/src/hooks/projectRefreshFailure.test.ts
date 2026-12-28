// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A refresh that fails is only logged, except when the project folder is not there (DT-006). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CONFINEMENT_MESSAGES } from '../../../shared/ipc/confinement'

const { showGlobalToast } = vi.hoisted(() => ({ showGlobalToast: vi.fn() }))
vi.mock('../components/Toast/toastService', () => ({ showGlobalToast }))
const { logger } = vi.hoisted(() => ({ logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() } }))
vi.mock('../utils/logger', () => ({ logger }))

import { reportRefreshFailure } from './projectRefreshFailure'

/** As a rejected `invoke` reaches the window */
const overIpc = (message: string): Error => new Error(`Error invoking remote method 'file:readDirectory': ConfinementError: ${message}`)

describe('reportRefreshFailure', () => {
  beforeEach(() => vi.clearAllMocks())

  it('tells the user when the project folder was not found', () => {
    reportRefreshFailure(overIpc(CONFINEMENT_MESSAGES.NOT_FOUND))
    expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'error', title: 'Failed to refresh project' })
    )
    expect(logger.error).toHaveBeenCalledOnce()
  })

  it.each([
    ['a denied folder', overIpc(CONFINEMENT_MESSAGES.PERMISSION_DENIED)],
    ['another error', new Error('EIO')],
    ['a value that is no error', 'broken']
  ])('only logs %s', (_what, failure) => {
    reportRefreshFailure(failure)
    expect(showGlobalToast).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledOnce()
  })
})
