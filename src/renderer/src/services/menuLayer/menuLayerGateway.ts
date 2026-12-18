// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Renderer menu-layer gateway: the one place `window.api.menuLayer` is read
 * (#530 plan slice 12). Without the bridge (a unit test, an old preload) every
 * call is a no-op and `status` answers "no layer", so every surface keeps the
 * DOM and still-picture path.
 */
import type { MenuLayerBridge, MenuLayerStatus } from '../../../../shared/ipc/menu-layer-schema'

const NO_LAYER: MenuLayerStatus = { menu: false, toast: false, label: false }

/** The bridge is read per call, so a test that swaps `window.api` is honoured. */
// `Window['api']` leaves this bridge out of its type; this module is the only place it is put back
const bridge = (): MenuLayerBridge | undefined =>
  (window as unknown as { api?: { menuLayer?: MenuLayerBridge } }).api?.menuLayer

export const menuLayerGateway: MenuLayerBridge = {
  open: (request) => bridge()?.open(request),
  update: (request) => bridge()?.update(request),
  close: (request) => bridge()?.close(request),
  toasts: (request) => bridge()?.toasts(request),
  find: (request) => bridge()?.find(request),
  status: async () => {
    const found = bridge()
    if (found === undefined) return NO_LAYER
    try {
      return await found.status()
    } catch {
      return NO_LAYER
    }
  },
  onEvent: (listener) => bridge()?.onEvent(listener) ?? (() => undefined)
}
