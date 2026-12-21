// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The target terminal's status, for display only (#530 slice 4, QG F10): what
 * the browser toolbar and a prompt dialog's target line show. The send never
 * asks this – main reads the foreground itself, right before the paste and
 * again before Enter (`terminal:sendPrompt`).
 *
 * A thin wrapper over the sender-gated `browser-tab:targetStatus` read, so the
 * previews, the editor and the browser reach one service rather than the
 * browser gateway. A failed read is `unknown`, never a rejection.
 */
import { browserTabGateway } from '../browserTabGateway'
import { logger } from '../../utils/logger'
import type { TargetStatus } from '../prompts/sendWords'

/**
 * Main answers from a process snapshot it may not have yet (Windows, design
 * Q8): it starts one and answers `fresh: false`. A reader asks again after
 * this wait, up to {@link TARGET_REASK_LIMIT} times, so it settles on the
 * real foreground.
 */
export const TARGET_REASK_MS = 1000
/** Most re-asks for one terminal before the answer stands. */
export const TARGET_REASK_LIMIT = 5

/** The foreground of `terminalId` as main reads it for display; `unknown` when the read fails. */
export async function terminalTargetStatus(terminalId: string): Promise<NonNullable<TargetStatus> & { readonly fresh: boolean }> {
  try {
    const { kind, process, fresh } = await browserTabGateway.targetStatus(terminalId)
    return { kind, process, fresh }
  } catch (error) {
    logger.warn('Terminal target status failed', { error: error instanceof Error ? error.message : String(error) })
    return { kind: 'unknown', process: null, fresh: false }
  }
}
