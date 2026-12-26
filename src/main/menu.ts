// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import {
  BrowserWindow,
  Menu,
  app,
  MenuItemConstructorOptions,
  type BaseWindow,
  type Input,
  type KeyboardEvent,
  type WebContents
} from 'electron'
import { spawnNewInstance } from './utils/spawnNewInstance'
import { PREVIEW } from '../shared/constants'
import { BROWSER_TAB_EVENTS } from '../shared/ipc/browser-tab-channels'
import { NewTabCommandEventSchema } from '../shared/ipc/browser-tab-chrome-schema'
import { appWebContentsKind } from './ipc/appWebContents'
import { followProjectInMenu, projectMenuItems, type FollowedProject } from './menuProjectItems'
import { mainWindowOf } from './menuTarget'

/**
 * **New browser tab** (spec 025, 025-FR-001; commit 18): told to the window
 * the menu acted on – the one Electron hands the click, else the focused one –
 * when it is an Erfana main window, never a popup or overlay. `byKey` marks the
 * accelerator, so the renderer opens a tab from Ctrl/Cmd+T only while focus
 * is in the editor area – elsewhere (a terminal, say) the key keeps its
 * meaning there. A browser tab's own focus never reaches this item: its key
 * routers consume Ctrl/Cmd+T first (ADR 0011 decisions 12–13).
 */
export function sendNewBrowserTab(target: BaseWindow | undefined, byKey: boolean): void {
  mainWindowOf(target)?.webContents.send(BROWSER_TAB_EVENTS.newTabCommand, NewTabCommandEventSchema.parse({ byKey }))
}

/**
 * Routes a zoom request to a previewed page when one has keyboard focus.
 *
 * A late-bound holder rather than a constructor argument because the menu is
 * installed before the preview graph is built, and it must survive the graph
 * being torn down and rebuilt by the feature's global off-switch.
 *
 * Returns `true` when a preview took the zoom, so the menu falls through to the
 * host window only when no preview was focused.
 */
let previewZoomHandler: ((step: number) => Promise<boolean>) | null = null

/**
 * Register (or clear, with `null`) the preview zoom route.
 *
 * WHY THE MENU CANNOT KEEP `role: 'zoomIn'`. A menu accelerator is global to the
 * app, so with a previewed page focused Cmd/Ctrl-+ would fire the role AND be
 * forwarded to the page through `before-input-event` — zooming the host window
 * and the page at once, in opposite directions as far as the reader is
 * concerned. The roles are therefore replaced by handlers that ask the preview
 * first.
 */
export function setPreviewZoomHandler(
  handler: ((step: number) => Promise<boolean>) | null
): void {
  previewZoomHandler = handler
}

/**
 * Reloads the page of the window's active preview tab, when it has one.
 * Late-bound for the same reasons as {@link previewZoomHandler}. Returns
 * `true` when the active tab is a preview, also when it has no page to reload:
 * the window must not reload over it.
 */
let previewReloadHandler: ((windowId: number, ignoreCache: boolean) => boolean) | null = null

/**
 * Register (or clear, with `null`) the preview reload route.
 *
 * WHY THE MENU CANNOT KEEP `role: 'reload'`. The role reloads Erfana's own
 * window, whatever is on screen. With an HTML preview open, Cmd/Ctrl+R means
 * "reload this page" – as it does in a browser tab – and the role closed the
 * project and every tab instead.
 */
export function setPreviewReloadHandler(
  handler: ((windowId: number, ignoreCache: boolean) => boolean) | null
): void {
  previewReloadHandler = handler
}

/**
 * Whether a menu item was run by its key and not picked in the menu. Electron
 * sets `triggeredByAccelerator` for every run without a mouse button, so an item
 * picked with the arrows and Enter has it too – but no modifier key.
 *
 * @param event - The click event; `undefined` when code runs the item
 */
function pressedAsKey(event: KeyboardEvent | undefined): boolean {
  return event?.triggeredByAccelerator === true && (event.metaKey === true || event.ctrlKey === true)
}

/**
 * A View-menu reload item that prefers the active preview tab over the window.
 * In a packaged build the key never reloads the window: a slip of the hand
 * would close the project. The item picked in the menu still does.
 */
function reloadItem(label: string, accelerator: string, ignoreCache: boolean): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: (_item, _window, event) => {
      const window = BrowserWindow.getFocusedWindow()
      if (window === null || window.isDestroyed()) return
      if (previewReloadHandler?.(window.id, ignoreCache) === true) return
      if (app.isPackaged && pressedAsKey(event)) return
      if (ignoreCache) window.webContents.reloadIgnoringCache()
      else window.webContents.reload()
    }
  }
}

/** Keys that only modify another one: pressing or holding one runs no menu item. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Meta', 'Control', 'Shift', 'Alt'])

/**
 * The window keys of a packaged build, on one window's `webContents`. Takes the
 * place of `optimizer.watchWindowShortcuts` (`@electron-toolkit/utils`) there,
 * whose block on Cmd/Ctrl+R also kept the key from an HTML preview.
 *
 * - **Cmd/Ctrl+R, also with Shift**, reaches Erfana's page and never the menu:
 *   the active preview tab reloads itself (`usePreviewReloadKey.ts`), a terminal
 *   keeps its Ctrl+R, and otherwise nothing happens. In any other window (a
 *   popup, an overlay) the key stays blocked.
 * - **Cmd/Ctrl+Minus and Cmd/Ctrl+Shift+Equal** stay blocked, as the helper has them.
 *
 * @param contents - The `webContents` of a window that was just created
 */
export function watchPackagedShortcuts(contents: WebContents): void {
  contents.on('before-input-event', (event, input: Input) => {
    if (input.type !== 'keyDown') return
    const primary = input.control || input.meta
    // The letter too: the menu matches it, and on some keyboards it sits on another key.
    const reload = primary && (input.code === 'KeyR' || input.key.toLowerCase() === 'r')
    // Read when the renderer hands the key back, so only the next real key may change it – not a modifier.
    if (!MODIFIER_KEYS.has(input.key)) contents.setIgnoreMenuShortcuts(reload)
    const blockedReload = reload && appWebContentsKind(contents) !== 'main'
    const blockedZoom = primary && (input.code === 'Minus' || (input.code === 'Equal' && input.shift))
    if (blockedReload || blockedZoom) event.preventDefault()
  })
}

/** Apply a zoom step to the focused window's own web contents. */
function zoomFocusedWindow(step: number): void {
  const wc = BrowserWindow.getFocusedWindow()?.webContents
  if (wc === undefined) {
    return
  }
  const next =
    step === 0
      ? 0
      : Math.min(PREVIEW.MAX_ZOOM_LEVEL, Math.max(PREVIEW.MIN_ZOOM_LEVEL, wc.getZoomLevel() + step))
  wc.setZoomLevel(next)
}

/** Linux's counterpart of the macOS "Zoom" window item: maximize, or restore. */
function maximizeItem(): MenuItemConstructorOptions {
  return {
    label: 'Maximize',
    click: (_item, window): void => {
      if (!(window instanceof Object) || !('isMaximized' in window)) return
      const target = window as BrowserWindow
      if (target.isMaximized()) target.unmaximize()
      else target.maximize()
    }
  }
}

/** A View-menu zoom item that prefers a focused preview over the window. */
function zoomItem(label: string, accelerator: string, step: number): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: () => {
      void (async () => {
        if (previewZoomHandler !== null && (await previewZoomHandler(step))) {
          return
        }
        zoomFocusedWindow(step)
      })()
    }
  }
}

/**
 * Creates the application menu with Edit roles for native clipboard support.
 *
 * Electron requires Menu.setApplicationMenu() with Edit roles for native
 * clipboard shortcuts (Cmd+C/V, Ctrl+C/V) to work in standard HTML elements
 * like <textarea> and <input>.
 *
 * Note: xterm.js terminals use custom handlers (useTerminalClipboard) and
 * Monaco Editor has built-in handling - neither requires this menu.
 *
 * @returns The configured application menu
 */
export function createApplicationMenu(): Menu {
  const isMac = process.platform === 'darwin'
  const isLinux = process.platform === 'linux'

  const template: MenuItemConstructorOptions[] = [
    // macOS app menu
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    // File menu
    {
      label: 'File',
      submenu: [
        {
          label: 'New Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: (): void => {
            spawnNewInstance()
          }
        },
        {
          label: 'New browser tab', // spec-fixed (025-FR-001), so not Title Case
          accelerator: 'CmdOrCtrl+T',
          click: (_item, window, event): void => {
            sendNewBrowserTab(window, event.triggeredByAccelerator === true)
          }
        },
        { type: 'separator' },
        ...projectMenuItems(),
        ...(!isMac
          ? [
              { type: 'separator' as const },
              ...(isLinux ? [{ role: 'about' as const }] : []),
              { role: 'quit' as const }
            ]
          : [])
      ]
    },
    // Edit menu (CRITICAL for clipboard in standard HTML elements)
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    // View menu
    {
      label: 'View',
      submenu: [
        reloadItem('Reload', 'CommandOrControl+R', false),
        reloadItem('Force Reload', 'CommandOrControl+Shift+R', true),
        { role: 'toggleDevTools' },
        { type: 'separator' },
        zoomItem('Actual Size', 'CommandOrControl+0', 0),
        zoomItem('Zoom In', 'CommandOrControl+Plus', 1),
        zoomItem('Zoom Out', 'CommandOrControl+-', -1),
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    // Window menu
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        // The `zoom` role does nothing on Linux.
        isLinux ? maximizeItem() : { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const }]
          : [{ role: 'close' as const }])
      ]
    }
  ]

  return Menu.buildFromTemplate(template)
}

/** Puts the application menu in place and keeps its project item in step with the open project. */
export function installApplicationMenu(session: FollowedProject): void {
  const menu = createApplicationMenu()
  Menu.setApplicationMenu(menu)
  followProjectInMenu(menu, session)
}
