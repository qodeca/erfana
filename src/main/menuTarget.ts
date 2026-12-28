// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which window a menu item acts on, and how the item was run. */
import { BrowserWindow, type BaseWindow, type KeyboardEvent } from 'electron'
import { appWebContentsKind } from './ipc/appWebContents'

const isMainWindow = (window: BrowserWindow): boolean =>
  !window.isDestroyed() && appWebContentsKind(window.webContents) === 'main'

/** The main window, brought back when minimized and put in front, so the user sees the answer. */
export function frontMainWindow(): BrowserWindow | null {
  const main = BrowserWindow.getAllWindows().find(isMainWindow) ?? null
  if (main?.isMinimized()) main.restore()
  main?.focus()
  return main
}

/**
 * The window Electron hands the click, else the focused one – when it is an
 * Erfana main window, never a popup or an overlay.
 *
 * With no window in focus (on macOS the menu stays while the window is
 * minimized) it is {@link frontMainWindow}.
 */
export function mainWindowOf(target: BaseWindow | undefined): BrowserWindow | null {
  const window = target instanceof BrowserWindow ? target : BrowserWindow.getFocusedWindow()
  if (window !== null) return isMainWindow(window) ? window : null
  return frontMainWindow()
}

/**
 * Whether a menu item was run by its key and not picked in the menu. Electron
 * sets `triggeredByAccelerator` for every run without a mouse button, so an item
 * picked with the arrows and Enter has it too – but no modifier key.
 *
 * @param event - The click event; `undefined` when code runs the item
 */
export function pressedAsKey(event: KeyboardEvent | undefined): boolean {
  return event?.triggeredByAccelerator === true && (event.metaKey === true || event.ctrlKey === true)
}
