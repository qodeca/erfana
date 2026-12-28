// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * IPC handlers for quit confirmation
 *
 * Handles communication between main and renderer process for quit confirmation.
 * Main process sends quit request, renderer responds with proceed/cancel. The
 * renderer also says whether it listens, so main never asks a silent page.
 *
 * @see Issue #64 - quit confirmation feature
 */

import { QuitConfirmResponseSchema, QuitListeningSchema } from '../../shared/ipc/quit-schema'
import { logger } from '../services/LoggingService'
import { registerOn } from './registry'

/**
 * Register quit confirmation IPC handlers
 *
 * @param onResponse - Callback when renderer responds to quit request
 */
export function registerQuitHandlers(onResponse: (proceed: boolean) => void): void {
  /**
   * Receive quit confirmation response from renderer
   * One-way channel from renderer
   */
  registerOn('quit:confirmResponse', (_event, payload: unknown) => {
    // Validate response payload
    const result = QuitConfirmResponseSchema.safeParse(payload)
    if (!result.success) {
      logger.error('Invalid quit response from renderer', undefined, {
        issues: result.error.issues
      })
      // On invalid response, allow quit to prevent user being stuck
      onResponse(true)
      return
    }

    logger.info('Quit response received', { proceed: result.data.proceed })
    onResponse(result.data.proceed)
  })
}

/**
 * Register the handler for `quit:listening`: one-way, the renderer says when it
 * starts and when it stops to hear `quit:requested`.
 *
 * An invalid payload changes nothing: reading it as "not listening" would let a
 * quit skip the question about unsaved text.
 *
 * @param onListening - Callback with whether the renderer listens
 */
export function registerQuitListeningHandler(onListening: (listening: boolean) => void): void {
  registerOn('quit:listening', (_event, payload: unknown) => {
    const result = QuitListeningSchema.safeParse(payload)
    if (!result.success) {
      logger.error('Invalid quit listening message from renderer', undefined, { issues: result.error.issues })
      return
    }
    onListening(result.data.listening)
  })
}
