// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { ProjectSession } from '../services/session/ProjectSession'
import { registerExternalFileHandlers } from './external-file-handlers'
import { registerOutsideFileHandlers } from './outside-file-handlers'
import { registerTerminalLinkHandlers } from './terminal-link-handlers'

/** The channels that reach files outside the open project: bringing them in, opening them in place, and the links a program sets in the terminal. */
export function registerBeyondProjectHandlers(session: ProjectSession): void {
  registerExternalFileHandlers(session)
  registerOutsideFileHandlers(session)
  registerTerminalLinkHandlers()
}
