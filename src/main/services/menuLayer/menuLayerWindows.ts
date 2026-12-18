// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer of each app window, built when the window is created (#530
 * plan slice 12 step 2; plan addendum: attached and hidden from window
 * creation, so the first open does not wait for a page to load or a view to
 * be added).
 *
 * {@link installMenuLayer} is the one call `createWindow` makes: on a
 * platform where the layer runs (`menuLayerSupported`) it builds the
 * window's {@link MenuLayerHost} with its two views and, under them, the
 * window's {@link FindLayer} with its one, registers them as
 * `layer` views of the window's view stack (so every page add re-raises
 * them), closes an open menu when the window loses focus, hides every layer
 * surface when the window's page reloads or its renderer is gone
 * ({@link hideLayerWithPage}), and tears the views down with the window.
 * The main window's channels are registered on the first install. Elsewhere it registers the channels only, and `status`
 * answers "no layer", so every surface keeps the still-picture path.
 */
import { app, BrowserWindow, webContents, type WebContents } from 'electron'
import { MENU_LAYER_CHANNELS } from '../../../shared/ipc/menu-layer-channels'
import { registerMenuLayerHandlers } from '../../ipc/menu-layer-handlers'
import { mainClock } from '../../utils/mainClock'
import { canPlaceBandWindow } from '../browser/pick/pickBandWindow'
import { loadIsTakingFocus } from '../preview/previewLoadFocusGuard'
import { logger } from '../LoggingService'
import { windowViewStack } from '../windowViews/WindowViewStack'
import { createElectronLayerView } from './layerView'
import { FindLayer } from './FindLayer'
import { MenuLayerHost } from './MenuLayerHost'
import { hideLayerWithPage } from './layerPageWatch'
import { menuLayerSupported } from './menuLayerSupport'

/** Each window's layer, by its main `webContents` id. */
const hosts = new Map<number, MenuLayerHost>()
/** Each window's find layer (`FindLayer.ts`), by its main `webContents` id. */
const finds = new Map<number, FindLayer>()
let handlersRegistered = false

/**
 * The layer of the window that owns `contents`, or `null`.
 *
 * @param contents - The main window's `webContents` (a request's sender)
 */
export function menuLayerOf(contents: Pick<WebContents, 'id'> | null | undefined): MenuLayerHost | null {
  return contents === null || contents === undefined ? null : (hosts.get(contents.id) ?? null)
}

/** Whether the Select-mode label can be drawn over a browser page here: the layer runs and a child window can be placed. */
export function labelOverPageSupported(): boolean {
  return (
    menuLayerSupported(process.platform, process.env) &&
    canPlaceBandWindow(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform'))
  )
}

/**
 * Build `window`'s menu layer (where supported) and register the channels once.
 *
 * @param window - A main app window, right after it is created
 */
export function installMenuLayer(window: BrowserWindow): void {
  if (!handlersRegistered) {
    handlersRegistered = true
    registerMenuLayerHandlers({ hostOf: (event) => menuLayerOf(event.sender), findOf: (event) => finds.get(event.sender.id) ?? null })
  }
  if (!menuLayerSupported(process.platform, process.env)) return
  const contentsId = window.webContents.id
  let host: MenuLayerHost
  let find: FindLayer
  try {
    const stack = windowViewStack(window)
    // Built first, so its view is registered first and sits under the menu and toast views.
    find = new FindLayer({
      window,
      clock: mainClock,
      eventChannel: MENU_LAYER_CHANNELS.EVENT,
      createView: (events) => createElectronLayerView({ surface: 'find', clock: mainClock, events, attach: (view) => stack.add(view, 'layer') })
    })
    host = new MenuLayerHost({
      window,
      clock: mainClock,
      eventChannel: MENU_LAYER_CHANNELS.EVENT,
      labelSupported: labelOverPageSupported(),
      // Only a page of this window: another window's reload has nothing to do with this window's menu.
      focusTakenByLoad: () => {
        const focused = webContents.getFocusedWebContents()
        return focused !== null && loadIsTakingFocus(focused) && stack.ownsContents(focused)
      },
      createView: (surface, events) =>
        createElectronLayerView({ surface, clock: mainClock, events, attach: (view) => stack.add(view, 'layer') })
    })
  } catch (error) {
    logger.warn('The menu layer could not be built; menus keep the still picture', {
      error: error instanceof Error ? error.message : String(error)
    })
    return
  }
  hosts.set(contentsId, host)
  finds.set(contentsId, find)
  const onBlur = (): void => host.windowBlurred()
  const onFocus = (): void => host.windowFocused()
  window.on('blur', onBlur)
  window.on('focus', onFocus)
  const stopPageWatch = hideLayerWithPage(window.webContents, host)
  const stopFindPageWatch = hideLayerWithPage(window.webContents, find)
  window.once('closed', () => {
    window.removeListener('blur', onBlur)
    window.removeListener('focus', onFocus)
    stopPageWatch()
    stopFindPageWatch()
    hosts.delete(contentsId)
    finds.delete(contentsId)
    host.destroy()
    find.destroy()
  })
}

/** Every window's layer, for the test hook. */
export function allMenuLayers(): ReadonlyMap<number, MenuLayerHost> {
  return hosts
}

/** The layer of the window whose main `webContents` id is `id` (test hook). */
export function menuLayerOfWindow(window: BrowserWindow | null): MenuLayerHost | null {
  return window === null || window.isDestroyed() ? null : menuLayerOf(window.webContents)
}

/** The find layer of `window`, or `null` (none built, or the window is gone). */
export function findLayerOfWindow(window: BrowserWindow | null): FindLayer | null {
  return window === null || window.isDestroyed() ? null : (finds.get(window.webContents.id) ?? null)
}
