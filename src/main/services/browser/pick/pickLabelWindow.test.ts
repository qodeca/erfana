// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select-mode label over a browser page (#530 slice 12 step 10): a
 * mouse-transparent, never-focused child window sized exactly to the drawn
 * label, top centre of the page area; and the per-tab manager.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { windows } = vi.hoisted(() => ({ windows: [] as Array<Record<string, unknown>> }))

vi.mock('electron', () => ({
  BaseWindow: vi.fn(function (this: Record<string, unknown>, options: unknown) {
    const state = { visible: false, destroyed: false }
    const own = new Map<string, () => void>()
    Object.assign(this, {
      options,
      state,
      own,
      once: vi.fn((name: string, fn: () => void) => void own.set(name, fn)),
      setIgnoreMouseEvents: vi.fn(),
      setBounds: vi.fn(),
      getBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
      showInactive: vi.fn(() => void (state.visible = true)),
      hide: vi.fn(() => void (state.visible = false)),
      isVisible: () => state.visible,
      isDestroyed: () => state.destroyed,
      destroy: vi.fn(() => void (state.destroyed = true)),
      contentView: { addChildView: vi.fn() }
    })
    windows.push(this)
  })
}))
vi.mock('../../menuLayer/layerView', () => ({ createElectronLayerView: vi.fn() }))

import type { BaseWindow } from 'electron'
import type { LayerModelMessage } from '../../../../shared/ipc/menu-layer-schema'
import type { LayerSurfaceView, LayerViewEvents } from '../../menuLayer/layerView'
import { labelBox, openLabelWindow, type LabelSurface } from './pickLabelWindow'
import { SelectLabels, type LabelTab } from './selectLabels'

function parentWindow() {
  const listeners = new Map<string, () => void>()
  return {
    listeners,
    on: vi.fn((name: string, fn: () => void) => listeners.set(name, fn)),
    removeListener: vi.fn((name: string) => listeners.delete(name)),
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false
  }
}

let events: LayerViewEvents
let view: LayerSurfaceView & { sent: LayerModelMessage[]; ready: boolean }
const createView = (e: LayerViewEvents, attach: (v: object) => void): LayerSurfaceView => {
  events = e
  view = {
    surface: 'label',
    webContentsId: 1,
    ready: true,
    sent: [],
    isReady: () => view.ready,
    send: (message) => void view.sent.push(message),
    setBounds: vi.fn(),
    getBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    setVisible: vi.fn(),
    isVisible: () => false,
    focus: vi.fn(),
    setZoomFactor: vi.fn(),
    armPointerGuard: vi.fn(),
    pointerGuardEndsAt: () => 0,
    keySource: () => null,
    destroy: vi.fn()
  }
  attach(view)
  return view
}

beforeEach(() => {
  windows.length = 0
})

describe('labelBox', () => {
  it('centres the label at the top of the page area', () => {
    expect(labelBox({ x: 100, y: 200, width: 600, height: 400 }, { width: 240.4, height: 22 })).toEqual({ x: 280, y: 200, width: 241, height: 22 })
  })

  it('never makes the label wider than the page area', () => {
    expect(labelBox({ x: 0, y: 0, width: 100, height: 50 }, { width: 300, height: 22 }).width).toBe(100)
  })
})

describe('openLabelWindow', () => {
  it('is a transparent, unfocusable, mouse-transparent child window, never shown before it is placed', () => {
    const parent = parentWindow()
    openLabelWindow(parent as unknown as BaseWindow, { clock: { now: () => 0 }, createView })
    const win = windows[0] as { options: Record<string, unknown>; setIgnoreMouseEvents: ReturnType<typeof vi.fn>; showInactive: ReturnType<typeof vi.fn> }
    expect(win.options).toMatchObject({ parent, show: false, frame: false, transparent: true, focusable: false })
    expect(win.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(win.showInactive).not.toHaveBeenCalled()
  })

  it('sends the words, then sizes the window exactly to the reported label and shows it inactive', () => {
    const parent = parentWindow()
    const label: LabelSurface = openLabelWindow(parent as unknown as BaseWindow, { clock: { now: () => 0 }, createView })
    label.show('Select mode · Esc to leave', () => ({ x: 0, y: 100, width: 800, height: 600 }))
    expect(view.sent).toEqual([{ surface: 'label', model: { revision: 1, text: 'Select mode · Esc to leave' } }])
    events.report({ kind: 'size', revision: 1, width: 200, height: 22 })
    const win = windows[0] as { setBounds: ReturnType<typeof vi.fn>; showInactive: ReturnType<typeof vi.fn> }
    expect(win.setBounds).toHaveBeenCalledWith({ x: 300, y: 100, width: 200, height: 22 })
    expect(win.showInactive).toHaveBeenCalled()
  })

  it('drops a size for older words and waits for the page to boot before sending', () => {
    const parent = parentWindow()
    const label = openLabelWindow(parent as unknown as BaseWindow, { clock: { now: () => 0 }, createView })
    view.ready = false
    label.show('one', () => ({ x: 0, y: 0, width: 800, height: 600 }))
    expect(view.sent).toEqual([])
    view.ready = true
    events.readyChanged(true)
    label.show('two', () => ({ x: 0, y: 0, width: 800, height: 600 }))
    events.report({ kind: 'size', revision: 1, width: 200, height: 22 })
    expect((windows[0] as { showInactive: ReturnType<typeof vi.fn> }).showInactive).not.toHaveBeenCalled()
  })

  it('hides while the page is out of its window and goes with its parent', () => {
    const parent = parentWindow()
    let area: { x: number; y: number; width: number; height: number } | null = { x: 0, y: 0, width: 800, height: 600 }
    const label = openLabelWindow(parent as unknown as BaseWindow, { clock: { now: () => 0 }, createView })
    label.show('x', () => area)
    events.report({ kind: 'size', revision: 1, width: 20, height: 22 })
    area = null
    label.move()
    const win = windows[0] as { hide: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }
    expect(win.hide).toHaveBeenCalled()
    parent.listeners.get('closed')!()
    expect(win.destroy).toHaveBeenCalled()
    expect(view.destroy).toHaveBeenCalled()
  })
})

describe('openLabelWindow – its own close (QG-8 #6)', () => {
  it('tells its owner once when the parent window closes, or the label window itself closes; never on destroy()', () => {
    const parent = parentWindow()
    const closed = vi.fn()
    openLabelWindow(parent as unknown as BaseWindow, { clock: { now: () => 0 }, createView, closed })
    const win = windows[0] as { own: Map<string, () => void>; destroy: ReturnType<typeof vi.fn> }
    parent.listeners.get('closed')!()
    win.own.get('closed')!()
    expect(closed).toHaveBeenCalledOnce()
    expect(win.destroy).toHaveBeenCalledOnce()

    const second = vi.fn()
    openLabelWindow(parentWindow() as unknown as BaseWindow, { clock: { now: () => 0 }, createView, closed: second })
    ;(windows[1] as { own: Map<string, () => void> }).own.get('closed')!()
    expect(second).toHaveBeenCalledOnce()

    const third = vi.fn()
    const label = openLabelWindow(parentWindow() as unknown as BaseWindow, { clock: { now: () => 0 }, createView, closed: third })
    label.destroy()
    ;(windows[2] as { own: Map<string, () => void> }).own.get('closed')!()
    expect(third).not.toHaveBeenCalled()
  })
})

describe('SelectLabels', () => {
  function surface(): LabelSurface & { calls: string[] } {
    const calls: string[] = []
    return {
      calls,
      show: (text) => void calls.push(`show:${text}`),
      move: () => void calls.push('move'),
      hide: () => void calls.push('hide'),
      destroy: () => void calls.push('destroy'),
      state: () => ({ visible: false, bounds: null, text: null })
    }
  }

  it('opens one label per tab, follows the page and goes with the tab', () => {
    const made = surface()
    let destroyed: (() => void) | null = null
    let moved: (() => void) | null = null
    const labels = new SelectLabels({ open: () => made, pageArea: () => ({ x: 0, y: 0, width: 1, height: 1 }), watch: (_tab, fn) => ((moved = fn), () => undefined) })
    const tab: LabelTab = { id: 't1', contents: { once: (_e, fn) => (destroyed = fn) } }
    labels.set(tab, 'a')
    labels.set(tab, 'b')
    moved!()
    labels.set(tab, null)
    expect(made.calls).toEqual(['show:a', 'show:b', 'move', 'hide'])
    destroyed!()
    expect(made.calls.at(-1)).toBe('destroy')
    expect(labels.has('t1')).toBe(false)
  })

  it('forgets the tab when its label window closes on its own, so the next words open a new one (QG-8 #6)', () => {
    const made = [surface(), surface()]
    const closers: Array<() => void> = []
    const labels = new SelectLabels({
      open: (_tab, closed) => (closers.push(closed), made[closers.length - 1]),
      pageArea: () => null,
      watch: () => () => undefined
    })
    const tab: LabelTab = { id: 't1', contents: { once: vi.fn() } }
    labels.set(tab, 'a')
    closers[0]()
    expect(labels.has('t1')).toBe(false)
    labels.set(tab, 'b')
    expect(made[1].calls).toEqual(['show:b'])
    // A late close of the first window leaves the second alone.
    closers[0]()
    expect(labels.has('t1')).toBe(true)
  })

  it('opens nothing where no label window can be placed', () => {
    const labels = new SelectLabels({ open: () => null, pageArea: () => null, watch: () => () => undefined })
    labels.set({ id: 't', contents: { once: vi.fn() } }, 'a')
    expect(labels.has('t')).toBe(false)
  })
})
