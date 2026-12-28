// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Keeps the app's shortcuts still while a modal dialog is open (DT-066).
 *
 * Every app shortcut (hide a panel, save, close a tab, refresh the tree) is a
 * bubble-phase `keydown` listener on `window` – the last stop of a key press.
 * This gate is the FIRST such listener, so it can end the press there: the
 * dialog, its text fields and the shared Escape listener have had it by then,
 * and no shortcut behind the dialog gets it. A new shortcut on `window` is
 * covered without a check of its own. A capture-phase shortcut runs before the
 * dialog, so it has to ask {@link isModalOpen} itself.
 */
import { getTopmostOverlay } from './overlayStack'

/**
 * Keys whose default must be stopped too: unclaimed, they reach the app menu,
 * which closes the window (W, on Windows and Linux) or reloads it (R).
 */
const MENU_WOULD_TAKE: ReadonlySet<string> = new Set(['w', 'r'])

/** Whether a modal surface (a dialog, Settings) is open. A context menu is not one. */
export function isModalOpen(): boolean {
  return getTopmostOverlay({ modalOnly: true }) !== null
}

function stopShortcutBehindModal(event: KeyboardEvent): void {
  // Only chords: Shift+F10 in a dialog's text field still opens its menu.
  if (!event.metaKey && !event.ctrlKey) return
  if (!isModalOpen()) return
  event.stopImmediatePropagation()
  if (MENU_WOULD_TAKE.has(event.key.toLowerCase())) event.preventDefault()
}

/**
 * Install the gate. Call once, before the app renders: listeners on one node
 * run in the order they were added.
 */
export function installModalShortcutGate(): void {
  window.addEventListener('keydown', stopShortcutBehindModal)
}
