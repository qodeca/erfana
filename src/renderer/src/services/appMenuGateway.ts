// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Renderer app menu gateway: the one place `window.api.appMenu` is read.
 *
 * @see AppMenuBridge
 */
import type { AppMenuBridge } from '../../../shared/ipc/app-menu-schema'

// `Window['api']` leaves this bridge out of its type; this module is the only place it is put back.
// Optional: the subscriber runs at module load, also in windows with another preload (popup, overlay).
const bridge = (): AppMenuBridge | undefined =>
  (window as unknown as { api?: { appMenu?: AppMenuBridge } }).api?.appMenu

export const appMenuGateway: AppMenuBridge = {
  onEditCommand: (callback) => bridge()?.onEditCommand(callback) ?? (() => {})
}
