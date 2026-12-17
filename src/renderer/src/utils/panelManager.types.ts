// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Interfaces for panel management
 * Enables dependency injection and testability for panelUtils
 */

import type { SendPromptResponse } from '../../../shared/ipc/terminal-schema'

/**
 * Interface for panel management operations
 * Abstracts the activity bar store's panel control
 */
export interface IPanelManager {
  /**
   * Set the active panel in a specific location
   * @param panel - Panel type to activate
   * @param location - Where to place the panel
   */
  setActivePanel(panel: 'terminal', location: 'left' | 'right'): void
}

/**
 * Interface for terminal operations
 * Abstracts the terminal store's operations
 */
export interface ITerminalManager {
  /**
   * Check if terminal is ready (has active terminal ID)
   * @returns True if terminal is initialized and ready
   */
  isReady(): boolean

  /**
   * Send text content to the terminal
   * @param content - Text to send
   * @param autoExecute - Whether to auto-execute (send Enter)
   * @returns Promise resolving to success status
   */
  sendToTerminal(content: string, autoExecute?: boolean): Promise<boolean>

  /**
   * Type a prompt into a named terminal, whether or not it is the active one,
   * through main's guarded `terminal:sendPrompt` (#530 slice 4): a bare shell
   * or no terminal refuses with nothing written; otherwise one bracketed paste,
   * then Enter unless `options.submit` is false. Optional so managers that
   * predate it still type-check; a prompt send fails when it is missing.
   * @param terminalId - The terminal to type into
   * @param content - Text to send
   * @param options - `submit: false` pastes without pressing Enter (default true)
   * @returns How main's send ended
   */
  sendToTerminalId?(terminalId: string, content: string, options?: { submit?: boolean }): Promise<SendPromptResponse>

  /** The active terminal's id, or null; a prompt to the active terminal goes through {@link sendToTerminalId}. */
  getActiveTerminalId?(): string | null

  /**
   * Wait for terminal to become ready using events (not polling)
   * Uses Zustand subscription for immediate notification when terminal is ready.
   * @param timeoutMs - Maximum time to wait (default 5000ms)
   * @returns Promise resolving to true if ready, false if timed out
   */
  waitForReady?(timeoutMs?: number): Promise<boolean>
}

/**
 * Combined managers for panel operations
 */
export interface PanelManagers {
  panelManager: IPanelManager
  terminalManager: ITerminalManager
}
