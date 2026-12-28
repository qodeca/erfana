// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { confinementCodeFromMessage } from '../../../shared/ipc/confinement'
import { showGlobalToast } from '../components/Toast/toastService'
import { logger } from '../utils/logger'
import { createRefreshErrorLog } from './useProjectManagement.logic'

/**
 * Report a failed refresh of the open project's tree.
 *
 * It is only logged, except when the project folder was not found: the tree
 * still shows the old files then, so the user is told why. Closing the project
 * is left to the watcher, which can tell a deleted folder from a drive that is
 * away for a moment.
 */
export function reportRefreshFailure(err: unknown): void {
  logger.error(createRefreshErrorLog(), err instanceof Error ? err : undefined)
  if (confinementCodeFromMessage(err instanceof Error ? err.message : String(err)) !== 'NOT_FOUND') return
  showGlobalToast({
    type: 'error',
    title: 'Failed to refresh project',
    message: 'The project folder was not found. It was moved, renamed or deleted, or its drive is not connected.'
  })
}
