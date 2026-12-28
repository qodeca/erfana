// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { ErrorCode } from '../../../shared/errors'
import { ProjectPathChecker } from '../ProjectPathChecker'

/** Longest wait to learn whether a folder that cannot be opened is gone */
const GONE_CHECK_TIMEOUT_MS = 2_000

const pathChecker = new ProjectPathChecker()

/**
 * The code a refused project folder is reported with.
 *
 * The access check refuses a missing folder and a denied one with the same
 * code. Only a folder that is really gone becomes `PROJECT_NOT_FOUND`, which
 * takes it off the recent list; a denied one, or one on a drive that is not
 * connected, keeps its code and its row.
 */
export async function refusalCode(requestedPath: string, code: ErrorCode): Promise<ErrorCode> {
  if (code !== ErrorCode.PATH_NOT_ACCESSIBLE) return code
  const { status } = await pathChecker.check(requestedPath, GONE_CHECK_TIMEOUT_MS)
  return status === 'gone' ? ErrorCode.PROJECT_NOT_FOUND : code
}
