// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { z } from 'zod'

/** The Edit menu commands the window runs itself: Monaco keeps its own undo steps and selection. */
export const EditCommandSchema = z.enum(['undo', 'redo', 'selectAll'])
export type EditCommand = z.infer<typeof EditCommandSchema>

/** What main tells the window when an Edit menu command was picked. */
export const EditCommandEventSchema = z.object({
  command: EditCommandSchema,
  /**
   * `true` when main could not run the engine's own command, because only the
   * window knows whether its page or a `<webview>` in it has the focus. The
   * window then runs it too.
   */
  runEngineCommand: z.boolean()
})
export type EditCommandEvent = z.infer<typeof EditCommandEventSchema>

/**
 * Shared contract for the preload `appMenu` bridge.
 *
 * Implemented by `window.api.appMenu` (preload, `appMenuBridge.ts`) and
 * consumed by the renderer app menu gateway.
 */
export interface AppMenuBridge {
  /** An Edit menu command was picked; returns the unsubscribe function. */
  onEditCommand(callback: (event: EditCommandEvent) => void): () => void
}
