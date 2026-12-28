// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** App menu IPC channel names. */

/** Events sent from main to the main window. */
export const APP_MENU_EVENTS = {
  /** Edit > Undo, Redo or Select All was picked with the pointer; the payload is an `EditCommand` */
  editCommand: 'app-menu:editCommand'
} as const
