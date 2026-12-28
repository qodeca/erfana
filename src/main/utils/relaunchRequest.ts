// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A restart the user asked for, kept until the app really quits.
 *
 * `app.relaunch()` cannot be taken back, and the quit that follows can be cancelled in its question (unsaved
 * text, a busy terminal). So the request is only noted here, and `before-quit` hands it to Electron once the
 * shutdown starts.
 */
import { app } from 'electron'

let requested = false

/** Start the app again after the next quit. */
export function requestRelaunch(): void {
  requested = true
}

/** The user stays in the app: forget the restart. */
export function cancelRelaunch(): void {
  requested = false
}

/** Called once, when the shutdown starts. */
export function relaunchIfRequested(): void {
  if (requested) app.relaunch()
}
