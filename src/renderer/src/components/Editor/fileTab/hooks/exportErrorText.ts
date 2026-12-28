// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The words of a PDF or Word export that failed: a plain sentence for a file
 * the system refused to write, never its code or the IPC prefix.
 *
 * @module exportErrorText
 */
import { classifyFsError, sanitizeIpcError, type FsErrorKind } from '../../../../utils/errorUtils'

const FS_REASONS: Record<FsErrorKind, string> = {
  'no-space': 'The disk is full. Free some space, then export again.',
  permission: 'Erfana is not allowed to write this file. Choose another name or folder.',
  'not-found': 'The folder no longer exists. Choose another folder.'
}

/** "EROFS: read-only file system, open '/…'": how Node starts the message of a file error. */
const ERRNO_MESSAGE = /^E[A-Z0-9]+: /

/**
 * @param message - What the export threw, or the `error` text main answered with
 * @returns One sentence for the "Export failed" toast
 */
export function formatExportError(message: string | undefined): string {
  if (!message) return 'Unknown error'
  const reason = sanitizeIpcError(new Error(message))
  if (!ERRNO_MESSAGE.test(reason)) return reason
  if (reason.startsWith('EBUSY')) return 'The file is open in another program. Close it there, then export again.'
  const kind = classifyFsError(reason)
  return kind === null ? 'The file could not be written. Choose another name or folder.' : FS_REASONS[kind]
}
