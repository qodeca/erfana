// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Dedicated preload of the menu layer's views (#530 plan slice 12 step 2, QG
 * SEC-5): `window.menuLayerApi`, three calls and nothing else.
 *
 * - `ready()` – the page booted;
 * - `onModel(callback)` – what to draw (a data-only model, or `null`);
 * - `report(report)` – the laid-out size, a chosen item, a dismissal, a
 *   toast's action or close.
 *
 * Main listens on the layer's own `webContents.ipc` only (`layerView.ts`),
 * checks the sender frame and parses every report with a strict schema, so
 * this surface can reach nothing else. Note what is NOT here: `logging:log`
 * and every `window.api` bridge – a layer is not an app window.
 *
 * The channel names are spelled out rather than imported: two preload
 * entries that value-import one module get a shared chunk a sandboxed
 * preload cannot `require` (see `imageExport.ts`). Each is typed against the
 * canonical constant, so a rename fails `npm run typecheck` here, and
 * `menuLayer.test.ts` asserts the same at runtime.
 */
import { contextBridge, ipcRenderer } from 'electron'
// TYPE-ONLY on purpose: a value import would create a shared preload chunk.
import type { MENU_LAYER_CHANNELS } from '../shared/ipc/menu-layer-channels'

type Channels = typeof MENU_LAYER_CHANNELS

/** Inlined `MENU_LAYER_CHANNELS.LAYER_READY`. */
export const LAYER_READY_CHANNEL: Channels['LAYER_READY'] = 'menu-layer:layer-ready'
/** Inlined `MENU_LAYER_CHANNELS.LAYER_MODEL`. */
export const LAYER_MODEL_CHANNEL: Channels['LAYER_MODEL'] = 'menu-layer:layer-model'
/** Inlined `MENU_LAYER_CHANNELS.LAYER_REPORT`. */
export const LAYER_REPORT_CHANNEL: Channels['LAYER_REPORT'] = 'menu-layer:layer-report'

/** What the layer page gets on `window.menuLayerApi`. */
export const menuLayerApi = {
  /** Tell main the page booted and can take a model. */
  ready: (): void => {
    ipcRenderer.send(LAYER_READY_CHANNEL)
  },
  /** Hear each model; called once at boot. */
  onModel: (callback: (message: unknown) => void): void => {
    ipcRenderer.on(LAYER_MODEL_CHANNEL, (_event, message: unknown) => callback(message))
  },
  /** Send one report; main parses it strictly. */
  report: (report: object): void => {
    ipcRenderer.send(LAYER_REPORT_CHANNEL, report)
  }
}

contextBridge.exposeInMainWorld('menuLayerApi', menuLayerApi)
