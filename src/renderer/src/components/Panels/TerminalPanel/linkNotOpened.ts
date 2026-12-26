// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { logger } from '../../../utils/logger'
import { showErrorToast } from '../../../utils/toastHelpers'

/** The toast title of every link that did not open. */
export const LINK_NOT_OPENED_TITLE = 'Link not opened'

/**
 * Report a link that failed to open: no URL in the log. A browser tab that could
 * not load reports itself (`openBrowserTabAt`) and never gets here.
 */
export function warnTerminalLinkNotOpened(error: unknown): void {
  logger.warn('Terminal link not opened', { error: error instanceof Error ? error.message : String(error) })
  showErrorToast(LINK_NOT_OPENED_TITLE, 'Something went wrong. Copy the address to open it yourself.')
}
