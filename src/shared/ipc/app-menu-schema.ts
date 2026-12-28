// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { z } from 'zod'

/** The Edit menu commands the window runs itself: Monaco keeps its own undo steps and selection. */
export const EditCommandSchema = z.enum(['undo', 'redo', 'selectAll'])
export type EditCommand = z.infer<typeof EditCommandSchema>

/**
 * Shared contract for the preload `appMenu` bridge.
 *
 * Implemented by `window.api.appMenu` (preload, `appMenuBridge.ts`) and
 * consumed by the renderer app menu gateway.
 */
export interface AppMenuBridge {
  /** An Edit menu command was picked; returns the unsubscribe function. */
  onEditCommand(callback: (command: EditCommand) => void): () => void
}
