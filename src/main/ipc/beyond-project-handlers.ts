// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { ProjectSession } from '../services/session/ProjectSession'
import { registerExternalFileHandlers } from './external-file-handlers'
import { registerOutsideFileHandlers } from './outside-file-handlers'

/** The channels that reach files outside the open project: bringing them in, and opening them in place. */
export function registerBeyondProjectHandlers(session: ProjectSession): void {
  registerExternalFileHandlers(session)
  registerOutsideFileHandlers(session)
}
