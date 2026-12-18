// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which menu-layer views of this window can draw now (#530 plan slice 12):
 * the `menu` view (menus, dropdowns), the `toast` view (the toast stack over
 * a page) and the browser's Select-mode `label` over the page.
 *
 * Asked once (`menu-layer:status`) and kept current from main's `status`
 * events. Until main answers – and wherever the layer is off (Windows, a
 * failed load) – everything reads `false`, so a surface takes the DOM path
 * with the still picture: the fallback is the default, never the guess.
 *
 * Started by {@link ensureMenuLayerStatus}, which the surfaces call on mount;
 * idempotent.
 */
import { create } from 'zustand'
import type { MenuLayerStatus } from '../../../../shared/ipc/menu-layer-schema'
import { menuLayerGateway } from './menuLayerGateway'

export const useMenuLayerStatus = create<MenuLayerStatus>(() => ({ menu: false, toast: false, label: false }))

let started = false

/** Ask main once and follow its `status` events from then on. */
export function ensureMenuLayerStatus(): void {
  if (started) return
  started = true
  menuLayerGateway.onEvent((event) => {
    if (event.kind === 'status') useMenuLayerStatus.setState(event.status)
  })
  void menuLayerGateway.status().then((status) => useMenuLayerStatus.setState(status))
}

/** Whether the `menu` layer can draw now (read outside React). */
export function menuLayerReady(): boolean {
  return useMenuLayerStatus.getState().menu
}

/** Test seam: forget the subscription and the answer. */
export function resetMenuLayerStatusForTests(): void {
  started = false
  useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
}
