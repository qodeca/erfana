// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One menu-layer view: a transparent `WebContentsView` that draws one surface
 * (`menu`, `toast` or `label`) of Erfana's own UI over a live page (#530 plan
 * slice 12 steps 2 and 5; QG A4, M4, SEC-5, SEC-6).
 *
 * - **Pre-warmed** (plan addendum): created, loaded and attached hidden when
 *   its window is created; shown with `setVisible(true)`, never by adding it,
 *   because a first add can take a second to draw on Linux.
 * - **Frame-scoped IPC only**: its two channels are on its own
 *   `webContents.ipc`; a message is accepted only from its top-level frame at
 *   the URL the page answered `ready` from, and every report is parsed with a
 *   strict schema. It is not an app window (`appWebContents.ts`), so it can
 *   reach nothing on the global `ipcMain`.
 * - **Clickjacking guard** (SEC-6): pointer presses and releases are ignored
 *   for {@link POINTER_GUARD_MS} after the view is shown or its items change
 *   ({@link LayerSurfaceView.armPointerGuard}), the same window as the click
 *   guard of ADR 0011 decision 16 – a press aimed at what was there before
 *   does not land on a new item.
 *
 * The Electron-free interface {@link LayerSurfaceView} is what
 * `MenuLayerHost` drives, so its rules are unit-tested with a fake.
 */
import { WebContentsView, type Input, type IpcMainEvent } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import type { Clock } from '../../../shared/clock'
import { MENU_LAYER_CHANNELS } from '../../../shared/ipc/menu-layer-channels'
import { LayerReportSchema, type LayerModelMessage, type LayerReport, type LayerSurface } from '../../../shared/ipc/menu-layer-schema'
import { logger } from '../LoggingService'
import { hardenLayerContents, MENU_LAYER_PAGE, menuLayerWebPreferences, prepareMenuLayerSession } from './menuLayerSession'
import { registerLayerContents } from './layerContentsShown'

/** How long after a show or an item change pointer presses are ignored (ADR 0011 decision 16's window). */
export const POINTER_GUARD_MS = 500

/** Fully transparent (`#AARRGGBB`): the page shows through wherever the layer draws nothing. */
const TRANSPARENT = '#00000000'

/** A rect in window DIP. */
export interface DipRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** What happens to a layer view, for its owner. */
export interface LayerViewEvents {
  /** A strict-parsed report from the layer page. */
  report(report: LayerReport): void
  /** The page booted (`true`) or its process went (`false`). */
  readyChanged(ready: boolean): void
  /** The view's `webContents` took (`true`) or lost (`false`) keyboard focus. */
  focusChanged(focused: boolean): void
}

/**
 * A layer view's keys before its page sees them (`before-input-event`): the window's browser keys hear a layer menu
 * there as they hear a DOM menu in the window (`browser/input/appWindowBrowserKeys.ts`, #530 D14).
 */
export interface LayerKeySource {
  on(event: 'before-input-event', listener: (event: { preventDefault(): void }, input: Input) => void): unknown
  removeListener(event: 'before-input-event', listener: (event: { preventDefault(): void }, input: Input) => void): unknown
}

/** The layer view as `MenuLayerHost` drives it. */
export interface LayerSurfaceView {
  readonly surface: LayerSurface
  /** The layer's `webContents` id (the test hook reads the page by it); never an app window. */
  readonly webContentsId: number
  /** The page booted and its process is alive. */
  isReady(): boolean
  /** Send the model to draw (`null` for nothing). */
  send(message: LayerModelMessage): void
  setBounds(bounds: DipRect): void
  /** Where the view sits in its window, DIP (the test hook reads it). */
  getBounds(): DipRect
  setVisible(visible: boolean): void
  isVisible(): boolean
  /** Give the layer keyboard focus (the menu only; never the toast view). */
  focus(): void
  /** Draw at the main window's zoom, so the layer's CSS px are the window's. */
  setZoomFactor(zoom: number): void
  /** Ignore pointer presses for {@link POINTER_GUARD_MS} from now. */
  armPointerGuard(): void
  /** When the pointer guard ends, on the view's clock (0 before it was ever armed) – the e2e test hook reads it. */
  pointerGuardEndsAt(): number
  /** The view's keys, or `null` once its `webContents` is gone. */
  keySource(): LayerKeySource | null
  /** Tear the view down (window closing). */
  destroy(): void
}

/** What an Electron layer view needs. */
export interface ElectronLayerViewDeps {
  readonly surface: LayerSurface
  readonly clock: Pick<Clock, 'now'>
  /** Put the (hidden) view on its window: the window's view stack, or a label window's own content view. */
  readonly attach: (view: WebContentsView) => void
  readonly events: LayerViewEvents
}

/** Built renderer directory and preload, relative to the compiled main-process `__dirname`. */
const RENDERER_DIR = join(__dirname, '../renderer')
const LAYER_PRELOAD = join(__dirname, '../preload/menuLayer.js')

/** The pointer events the clickjacking guard drops. */
const GUARDED_MOUSE = new Set(['mouseDown', 'mouseUp', 'contextMenu'])

/**
 * Create, harden, attach (hidden) and load one layer view.
 *
 * @param deps - {@link ElectronLayerViewDeps}
 * @returns The view, not yet ready – `events.readyChanged(true)` follows once the page booted
 */
export function createElectronLayerView(deps: ElectronLayerViewDeps): LayerSurfaceView {
  prepareMenuLayerSession(RENDERER_DIR)
  const view = new WebContentsView({ webPreferences: menuLayerWebPreferences(LAYER_PRELOAD) })
  view.setBackgroundColor(TRANSPARENT)
  view.setVisible(false)
  const contents = view.webContents
  hardenLayerContents(contents)
  let ready = false
  let visible = false
  registerLayerContents(contents, () => visible)
  /** The URL the page answered `ready` from: every later message must come from it. */
  let loadedUrl: string | null = null
  let guardUntil = 0

  const trusted = (event: IpcMainEvent): boolean => {
    const frame = event.senderFrame
    if (frame === null || frame === undefined || frame.parent !== null) return false
    const expected = loadedUrl ?? contents.getURL()
    if (frame.url !== expected) {
      logger.warn('Menu-layer message refused: sender frame mismatch', { surface: deps.surface })
      return false
    }
    return true
  }

  const setReady = (next: boolean): void => {
    if (ready === next) return
    ready = next
    deps.events.readyChanged(next)
  }

  contents.ipc.on(MENU_LAYER_CHANNELS.LAYER_READY, (event) => {
    if (!trusted(event)) return
    loadedUrl = contents.getURL()
    setReady(true)
  })
  contents.ipc.on(MENU_LAYER_CHANNELS.LAYER_REPORT, (event, payload: unknown) => {
    if (!trusted(event) || !ready) return
    const parsed = LayerReportSchema.safeParse(payload)
    if (!parsed.success) {
      logger.warn('Menu-layer report refused: malformed', { surface: deps.surface })
      return
    }
    deps.events.report(parsed.data)
  })
  contents.on('before-mouse-event', (event, mouse) => {
    if (GUARDED_MOUSE.has(mouse.type) && deps.clock.now() < guardUntil) event.preventDefault()
  })
  contents.on('focus', () => deps.events.focusChanged(true))
  contents.on('blur', () => deps.events.focusChanged(false))
  contents.on('render-process-gone', (_event, details) => {
    logger.warn('Menu-layer page process gone', { surface: deps.surface, reason: details.reason })
    loadedUrl = null
    setReady(false)
  })

  deps.attach(view)
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const query = { surface: deps.surface }
  const loading =
    is.dev && devUrl
      ? contents.loadURL(`${devUrl}/${MENU_LAYER_PAGE}?surface=${deps.surface}`)
      : contents.loadFile(join(RENDERER_DIR, MENU_LAYER_PAGE), { query })
  loading.catch((error: unknown) => {
    logger.warn('Menu-layer page failed to load', {
      surface: deps.surface,
      error: error instanceof Error ? error.message : String(error)
    })
  })

  return {
    surface: deps.surface,
    webContentsId: contents.id,
    isReady: () => ready && !contents.isDestroyed(),
    send: (message) => {
      if (!contents.isDestroyed()) contents.send(MENU_LAYER_CHANNELS.LAYER_MODEL, message)
    },
    setBounds: (bounds) => view.setBounds(bounds),
    getBounds: () => view.getBounds(),
    setVisible: (next) => {
      visible = next
      view.setVisible(next)
    },
    isVisible: () => visible,
    focus: () => {
      if (!contents.isDestroyed()) contents.focus()
    },
    setZoomFactor: (zoom) => {
      if (!contents.isDestroyed() && Number.isFinite(zoom) && zoom > 0) contents.setZoomFactor(zoom)
    },
    armPointerGuard: () => {
      guardUntil = deps.clock.now() + POINTER_GUARD_MS
    },
    pointerGuardEndsAt: () => guardUntil,
    keySource: () => (contents.isDestroyed() ? null : contents),
    destroy: () => {
      setReady(false)
      if (!contents.isDestroyed()) contents.close()
    }
  }
}
