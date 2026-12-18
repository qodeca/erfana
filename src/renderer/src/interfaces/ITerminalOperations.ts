// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import type { SendPromptRequest, SendPromptResponse } from '../../../shared/ipc/terminal-schema'

/**
 * Interface for terminal operations required by terminal store
 * Enables dependency injection and testing
 *
 * Follows Interface Segregation Principle - only includes methods actually used by the store
 */
export interface ITerminalOperations {
  /**
   * Write data to a terminal
   */
  write(
    terminalId: string,
    data: string
  ): Promise<{ success: boolean; error?: string }>

  /**
   * Type a prompt through main (`terminal:sendPrompt`): the shell guard, one
   * bracketed paste and, with `submit`, Enter – all main-side (#530 slice 4).
   */
  sendPrompt(request: SendPromptRequest): Promise<SendPromptResponse>
}
