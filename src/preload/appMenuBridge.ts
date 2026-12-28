// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Preload app menu bridge: the whole `window.api.appMenu` surface, typed as
 * {@link AppMenuBridge}. Main sends, the window listens; nothing goes back.
 */
import { APP_MENU_EVENTS } from '../shared/ipc/app-menu-channels'
import type { AppMenuBridge } from '../shared/ipc/app-menu-schema'
import { subscribe } from './ipcSubscribe'

export const appMenuBridge: AppMenuBridge = {
  onEditCommand: (callback) => subscribe(APP_MENU_EVENTS.editCommand, callback)
}
