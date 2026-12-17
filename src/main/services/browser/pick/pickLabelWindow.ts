// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's violet Select-mode label drawn OVER the page (#530 plan
 * slice 12 step 10, T1): a small borderless, transparent child window of the
 * page's window, like the pick band's (`pickBandWindow.ts`), holding one
 * menu-layer view in `label` mode, top centre of the page area.
 *
 * - **Display only, never in the way.** `setIgnoreMouseEvents(true)` before it
 *   is first shown: every press, hover and wheel over the label reaches the
 *   page beneath it, so the element under the label stays pickable.
 *   `focusable: false` and `showInactive()`: it never takes the keyboard.
 *   (A view inside the page's window could not do this: a view takes the
 *   mouse at its pixels, electron/electron#53841.)
 * - **The page no longer moves.** The slice-9 row above the page took 19 px
 *   from it whenever Select mode turned on, which armed the 500 ms "page
 *   moved" click guard under a resting pointer; over the page nothing moves.
 * - **Not on Wayland** (`canPlaceBandWindow`) and not where the menu layer is
 *   off: the renderer keeps the DOM row there (QG M5, accepted debt).
 *
 * The label's words come from the renderer (`selectModeLabel`, fitted with
 * `fitSelectLabel`); the layer page reports the drawn label's size and the
 * window is sized exactly to it.
 */
import { BaseWindow } from 'electron'
import type { Clock } from '../../../../shared/clock'
import type { LayerReport } from '../../../../shared/ipc/menu-layer-schema'
import { createElectronLayerView, type LayerSurfaceView, type LayerViewEvents } from '../../menuLayer/layerView'
import type { Box } from './pickGeometry'

/** The parent window's events the label follows. */
const MOVED = ['move', 'resize', 'restore', 'show'] as const
const HIDDEN = ['minimize', 'hide'] as const

/** One tab's label over its page. */
export interface LabelSurface {
  /**
   * Draw `text` top centre of the page area. `pageArea` is read at every placement (screen DIP, or `null` while
   * the page is out of its window), so a moved window or page area is followed. `covered` (screen DIP) are the
   * layer surfaces over the page – the find bar (UAT U15) – which the label keeps off: it moves left of them, or
   * hides while there is no room.
   */
  show(text: string, pageArea: () => Box | null, covered?: () => readonly Box[]): void
  /** The page area moved: place the label again. */
  move(): void
  hide(): void
  destroy(): void
  /** What the label shows now (the test hook reads it). */
  state(): LabelState
}

/** A label's state: drawn or not, where (screen DIP), and its words. */
export interface LabelState {
  readonly visible: boolean
  readonly bounds: Box | null
  readonly text: string | null
}

/** What the label needs; the Electron parts are injectable for tests. */
export interface LabelWindowDeps {
  readonly clock: Pick<Clock, 'now'>
  /** The label window closed on its own – its parent window closed, or it did – not through `destroy()`. */
  readonly closed?: () => void
  readonly createView?: (events: LayerViewEvents, attach: (view: object) => void) => LayerSurfaceView
}

/** The label's box: its size, top centre of the page area. */
export function labelBox(pageArea: Box, size: { width: number; height: number }): Box {
  const width = Math.min(Math.ceil(size.width), Math.max(0, pageArea.width))
  const height = Math.ceil(size.height)
  return { x: Math.round(pageArea.x + (pageArea.width - width) / 2), y: Math.round(pageArea.y), width, height }
}

/** The room kept between the label and a surface it moves aside for, DIP (`--space-2`). */
const COVER_GAP_PX = 4

/**
 * {@link labelBox}, kept off `covers` (screen DIP): top centre when that is clear, else just left of the leftmost
 * cover it meets, top of the page area; null when neither is clear and inside the page area.
 */
export function clearLabelBox(pageArea: Box, size: { width: number; height: number }, covers: readonly Box[]): Box | null {
  const centred = labelBox(pageArea, size)
  const meets = (box: Box): Box[] => covers.filter((cover) => overlaps(box, cover))
  const blocking = meets(centred)
  if (blocking.length === 0) return centred
  const x = Math.min(...blocking.map((cover) => cover.x)) - COVER_GAP_PX - centred.width
  const moved = { ...centred, x: Math.floor(x) }
  return moved.x >= pageArea.x && meets(moved).length === 0 ? moved : null
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * Open the label's (hidden) window over `parent`.
 *
 * @param parent - The browser tab's window
 * @param deps - {@link LabelWindowDeps}
 */
export function openLabelWindow(parent: BaseWindow, deps: LabelWindowDeps): LabelSurface {
  const window = new BaseWindow({
    parent,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    hiddenInMissionControl: true,
    title: ''
  })
  window.setIgnoreMouseEvents(true)
  let revision = 0
  let wanted: { text: string; area: () => Box | null; covered: () => readonly Box[] } | null = null
  let size: { width: number; height: number } | null = null
  const events: LayerViewEvents = {
    report: (report: LayerReport) => {
      if (report.kind !== 'size' || report.revision !== revision) return
      size = { width: report.width, height: report.height }
      place()
    },
    readyChanged: (ready) => {
      if (ready && wanted !== null) send()
    },
    focusChanged: () => undefined
  }
  const attach = (view: object): void => window.contentView.addChildView(view as never)
  const view = deps.createView?.(events, attach) ?? createElectronLayerView({ surface: 'label', clock: deps.clock, events, attach })

  function send(): void {
    if (wanted === null || !view.isReady()) return
    revision += 1
    view.send({ surface: 'label', model: { revision, text: wanted.text } })
  }

  function place(): void {
    if (window.isDestroyed() || wanted === null || size === null || parent.isDestroyed() || !parent.isVisible() || parent.isMinimized()) return
    const area = wanted.area()
    if (area === null) {
      hideWindow()
      return
    }
    const box = clearLabelBox(area, size, wanted.covered())
    if (box === null) {
      hideWindow()
      return
    }
    window.setBounds(box)
    view.setBounds({ x: 0, y: 0, width: box.width, height: box.height })
    view.setVisible(true)
    if (!window.isVisible()) window.showInactive()
  }

  function hideWindow(): void {
    if (!window.isDestroyed()) window.hide()
  }

  const listeners: Array<[string, () => void]> = [
    ...MOVED.map((name): [string, () => void] => [name, () => place()]),
    ...HIDDEN.map((name): [string, () => void] => [name, () => hideWindow()]),
    ['closed', () => closedOnItsOwn()]
  ]
  for (const [name, listener] of listeners) parent.on(name as 'move', listener)
  window.once('closed', () => closedOnItsOwn())

  let gone = false
  function destroy(): void {
    gone = true
    for (const [name, listener] of listeners.splice(0)) parent.removeListener(name as 'move', listener)
    view.destroy()
    if (!window.isDestroyed()) window.destroy()
  }

  /** Torn down by a close, not by its owner: the owner hears it once, after the teardown. */
  function closedOnItsOwn(): void {
    if (gone) return
    destroy()
    deps.closed?.()
  }

  return {
    show(text, area, covered = () => []) {
      const sameText = wanted?.text === text
      wanted = { text, area, covered }
      if (sameText && size !== null) {
        place()
        return
      }
      size = null
      send()
    },
    move() {
      place()
    },
    hide() {
      wanted = null
      size = null
      hideWindow()
      view.send({ surface: 'label', model: null })
    },
    destroy,
    state: () => ({
      visible: !window.isDestroyed() && window.isVisible(),
      bounds: window.isDestroyed() ? null : window.getBounds(),
      text: wanted?.text ?? null
    })
  }
}
