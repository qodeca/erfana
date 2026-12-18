// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Preload menu-layer bridge of the MAIN window (#530 plan slice 12 step 6):
 * `window.api.menuLayer`, typed as {@link MenuLayerBridge}. It opens, updates
 * and closes menus in the window's menu layer, hands it the toast stack, asks
 * which layers are ready and hears the layer's events. Every request is
 * sender-gated main-side (`menu-layer-handlers.ts`: a `main` window only).
 *
 * The layer views have their own preload (`menuLayer.ts`), never this one.
 */
import { ipcRenderer } from 'electron'
import { MENU_LAYER_CHANNELS } from '../shared/ipc/menu-layer-channels'
import type { MenuLayerBridge, MenuLayerEvent } from '../shared/ipc/menu-layer-schema'
import { subscribe } from './ipcSubscribe'

const C = MENU_LAYER_CHANNELS

export const menuLayerBridge: MenuLayerBridge = {
  open: (request) => ipcRenderer.send(C.OPEN, request),
  update: (request) => ipcRenderer.send(C.UPDATE, request),
  close: (request) => ipcRenderer.send(C.CLOSE, request),
  toasts: (request) => ipcRenderer.send(C.TOASTS, request),
  find: (request) => ipcRenderer.send(C.FIND, request),
  status: () => ipcRenderer.invoke(C.STATUS),
  onEvent: (listener) => subscribe<MenuLayerEvent>(C.EVENT, listener)
}
