// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Only a folder that is really gone may leave the recent list (DT-007). */
import { beforeEach, expect, it, vi } from 'vitest'
import { ErrorCode } from '../../../shared/errors'

const { check } = vi.hoisted(() => ({ check: vi.fn() }))
vi.mock('../ProjectPathChecker', () => ({
  ProjectPathChecker: class {
    check = check
  }
}))

import { refusalCode } from './refusalCode'

beforeEach(() => vi.clearAllMocks())

it('says "not found" for a folder that is gone', async () => {
  check.mockResolvedValue({ status: 'gone' })
  expect(await refusalCode('/p', ErrorCode.PATH_NOT_ACCESSIBLE)).toBe(ErrorCode.PROJECT_NOT_FOUND)
  expect(check).toHaveBeenCalledExactlyOnceWith('/p', expect.any(Number))
})

it.each([
  ['a folder that is there but refuses access', { status: 'found', realPath: '/p' }],
  ['a drive that is not connected, or gives no answer in time', { status: 'unknown' }]
])('keeps the code, and so the recent row, for %s', async (_name, answer) => {
  check.mockResolvedValue(answer)
  expect(await refusalCode('/p', ErrorCode.PATH_NOT_ACCESSIBLE)).toBe(ErrorCode.PATH_NOT_ACCESSIBLE)
})

it('keeps any other refusal without a look at the disk', async () => {
  expect(await refusalCode('/', ErrorCode.PATH_SYSTEM_DIR)).toBe(ErrorCode.PATH_SYSTEM_DIR)
  expect(check).not.toHaveBeenCalled()
})
