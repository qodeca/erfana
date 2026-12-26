// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which window a menu item acts on. */
import { BrowserWindow, type BaseWindow } from 'electron'
import { appWebContentsKind } from './ipc/appWebContents'

const isMainWindow = (window: BrowserWindow): boolean =>
  !window.isDestroyed() && appWebContentsKind(window.webContents) === 'main'

/**
 * The window Electron hands the click, else the focused one – when it is an
 * Erfana main window, never a popup or an overlay.
 *
 * With no window in focus (on macOS the menu stays while the window is
 * minimized) it is the main window, brought back so the user sees the answer.
 */
export function mainWindowOf(target: BaseWindow | undefined): BrowserWindow | null {
  const window = target instanceof BrowserWindow ? target : BrowserWindow.getFocusedWindow()
  if (window !== null) return isMainWindow(window) ? window : null
  const main = BrowserWindow.getAllWindows().find(isMainWindow) ?? null
  if (main?.isMinimized()) main.restore()
  main?.focus()
  return main
}
