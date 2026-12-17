// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Menu-layer IPC channel names (#530 plan slice 12, design D14; QG SEC-5).
 *
 * Two audiences in one file, so the whole surface is visible at once – the
 * pattern of `image-export-channels.ts`:
 *
 * - `OPEN`, `UPDATE`, `CLOSE`, `TOASTS`, `FIND` and `STATUS` are the
 *   main window's: registered on the global `ipcMain` through `registry.ts`
 *   and accepted only from a sender whose window kind is `main`. `EVENT` goes
 *   back to that window only.
 * - The `LAYER_*` channels belong to the layer views. They are NEVER
 *   registered globally: `LayerView` attaches them to the layer's own
 *   `webContents.ipc`, so nothing else can reach them, and a layer can reach
 *   nothing on the global `ipcMain` (its `webContents` is not an app window,
 *   `appWebContents.ts`).
 */

export const MENU_LAYER_CHANNELS = {
  /** main window → main, send: open a menu in the layer (two-phase, see `MenuLayerHost`). */
  OPEN: 'menu-layer:open',
  /** main window → main, send: the open menu's items changed (a new revision). */
  UPDATE: 'menu-layer:update',
  /** main window → main, send: close the menu `surfaceId` (it unmounted). */
  CLOSE: 'menu-layer:close',
  /** main window → main, send: the toast stack to draw in the toast layer, or `null` to hide it. */
  TOASTS: 'menu-layer:toasts',
  /** main window → main, send: the find bar to draw over the page, or `null` to hide it. */
  FIND: 'menu-layer:find',
  /** main window → main, invoke → `MenuLayerStatus`: which layers are ready. */
  STATUS: 'menu-layer:status',
  /** main → main window, send: `MenuLayerEvent`. */
  EVENT: 'menu-layer:event',
  /** layer → main, frame-scoped send: the page booted. */
  LAYER_READY: 'menu-layer:layer-ready',
  /** main → layer, send: the model to draw (`LayerModelMessage`). */
  LAYER_MODEL: 'menu-layer:layer-model',
  /** layer → main, frame-scoped send: `LayerReport`. */
  LAYER_REPORT: 'menu-layer:layer-report'
} as const

/** Union of every menu-layer channel name. */
export type MenuLayerChannel = (typeof MENU_LAYER_CHANNELS)[keyof typeof MENU_LAYER_CHANNELS]
