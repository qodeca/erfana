// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer, as the e2e suite reads and drives it (#530 plan slice 12,
 * design D14). Test builds only – reached through `./index` as
 * `__erfanaTestHooks.menuLayer`. Replaces the slice-1 probe hook.
 *
 * The layer views are not in the app's window list and have no Playwright
 * page, so this hook is the suite's only window into them:
 *
 * - `state()` – each layer of the main window: ready, shown, where (DIP);
 * - `menu()` – the open layer menu's items, as its page draws them;
 * - `toasts()` – the toast layer's titles;
 * - `pressMenuItem(label)` – a real pointer press on an item (the layer's
 *   pointer guard applies, so it answers whether the item was there);
 * - `pressKey(key)` – a real key press into the focused layer menu;
 * - `label(tabId)` – the Select-mode label over a browser tab's page.
 *
 * Never registers anything on `ipcMain`.
 */
import { webContents as allWebContents, type WebContents } from 'electron'
import { allMenuLayers } from '../services/menuLayer/menuLayerWindows'
import type { DipRect, LayerSurfaceView } from '../services/menuLayer/layerView'
import type { MenuLayerHost } from '../services/menuLayer/MenuLayerHost'
import type { LabelState } from '../services/browser/pick/pickLabelWindow'
import { selectLabelsForTests } from '../services/browser/pick/pickAppSetup'

/** Longest a layer page script may run. */
const EXEC_CAP_MS = 5_000

/** One layer view as the suite sees it. */
export interface LayerViewState {
  readonly ready: boolean
  readonly visible: boolean
  readonly bounds: DipRect
  /** When the view's pointer guard ends, on main's (test) clock: a press before then is dropped (QG SEC-6). */
  readonly pointerGuardEndsAt: number
}

/** The main window's menu layer. */
export interface MenuLayerState {
  /** `false` where the layer is off (Windows, `ERFANA_MENU_LAYER=0`): every surface takes the DOM path. */
  readonly installed: boolean
  readonly menuOpen: boolean
  /**
   * Whether the menu view's `webContents` has keyboard focus, as main sees it. The suite cannot read this from
   * the window's `document.hasFocus()`: Playwright's own session emulates focus for the page it drives.
   */
  readonly menuFocused: boolean
  readonly menu: LayerViewState | null
  readonly toast: LayerViewState | null
  readonly status: { readonly menu: boolean; readonly toast: boolean; readonly label: boolean }
}

/** One item the layer menu draws. */
export interface LayerMenuItem {
  readonly role: string | null
  readonly text: string
  readonly disabled: boolean
  readonly checked: string | null
  readonly testId: string | null
  /** Whether the item has keyboard focus in the layer. */
  readonly focused: boolean
}

export interface MenuLayerTestHook {
  state(): MenuLayerState
  menu(): Promise<{ readonly label: string | null; readonly items: readonly LayerMenuItem[] } | null>
  toasts(): Promise<readonly string[]>
  pressMenuItem(label: string): Promise<boolean>
  pressKey(key: string): boolean
  label(tabId: string): LabelState | null
}

function firstLayer(): MenuLayerHost | null {
  for (const host of allMenuLayers().values()) return host
  return null
}

function viewState(view: LayerSurfaceView): LayerViewState {
  return { ready: view.isReady(), visible: view.isVisible(), bounds: view.getBounds(), pointerGuardEndsAt: view.pointerGuardEndsAt() }
}

function contentsOf(view: LayerSurfaceView): WebContents | null {
  const contents = allWebContents.fromId(view.webContentsId)
  return contents === undefined || contents.isDestroyed() ? null : contents
}

function run<T>(contents: WebContents, script: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('menu layer script timed out')), EXEC_CAP_MS)
  })
  return Promise.race([contents.executeJavaScript(script, false) as Promise<T>, late]).finally(() => clearTimeout(timer))
}

const READ_MENU = `(() => {
  const menu = document.querySelector('[role="menu"]')
  if (menu === null) return null
  return {
    label: menu.getAttribute('aria-label'),
    items: Array.from(menu.children).map((item) => ({
      role: item.getAttribute('role'),
      text: item.querySelector('.context-menu-label')?.textContent ?? '',
      disabled: item.getAttribute('aria-disabled') === 'true',
      checked: item.getAttribute('aria-checked'),
      testId: item.getAttribute('data-testid'),
      focused: document.activeElement === item
    }))
  }
})()`

const READ_TOASTS = `Array.from(document.querySelectorAll('.toast-title')).map((title) => title.firstChild?.textContent ?? '')`

/** The centre of the item labelled by the JSON string literal `label`, in the layer page's CSS px, or `null`. */
const itemCentre = (label: string): string => `(() => {
  const wanted = ${JSON.stringify(label)}
  const item = Array.from(document.querySelectorAll('[role="menu"] > *')).find((node) => node.querySelector('.context-menu-label')?.textContent === wanted)
  if (item === undefined) return null
  const box = item.getBoundingClientRect()
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }
})()`

/** Builds the hook. */
export function createMenuLayerTestHook(): MenuLayerTestHook {
  return {
    state() {
      const host = firstLayer()
      if (host === null) {
        return { installed: false, menuOpen: false, menuFocused: false, menu: null, toast: null, status: { menu: false, toast: false, label: false } }
      }
      const views = host.views()
      const menuFocused = contentsOf(views.menu)?.isFocused() ?? false
      return { installed: true, menuOpen: host.isMenuOpen(), menuFocused, menu: viewState(views.menu), toast: viewState(views.toast), status: host.status() }
    },
    async menu() {
      const host = firstLayer()
      const contents = host === null ? null : contentsOf(host.views().menu)
      return contents === null ? null : run(contents, READ_MENU)
    },
    async toasts() {
      const host = firstLayer()
      const contents = host === null ? null : contentsOf(host.views().toast)
      return contents === null ? [] : run<string[]>(contents, READ_TOASTS)
    },
    async pressMenuItem(label) {
      const host = firstLayer()
      const contents = host === null ? null : contentsOf(host.views().menu)
      if (contents === null) return false
      const at = await run<{ x: number; y: number } | null>(contents, itemCentre(label))
      if (at === null) return false
      contents.sendInputEvent({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1 })
      contents.sendInputEvent({ type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1 })
      return true
    },
    pressKey(key) {
      const host = firstLayer()
      const contents = host === null ? null : contentsOf(host.views().menu)
      if (contents === null) return false
      contents.sendInputEvent({ type: 'keyDown', keyCode: key })
      contents.sendInputEvent({ type: 'keyUp', keyCode: key })
      return true
    },
    label(tabId) {
      return selectLabelsForTests()?.state(tabId) ?? null
    }
  }
}
