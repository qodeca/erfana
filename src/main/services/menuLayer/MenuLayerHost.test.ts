// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { createManualClock, type TestClock } from '../../../shared/clock'
import type { LayerModelMessage, MenuLayerEvent, MenuModel, MenuOpenRequest, ToastsRequest } from '../../../shared/ipc/menu-layer-schema'
import type { DipRect, LayerKeySource, LayerSurfaceView, LayerViewEvents } from './layerView'
import { MEASURE_TIMEOUT_MS, MenuLayerHost } from './MenuLayerHost'

/** A layer view that records what the host did to it. */
interface FakeView extends LayerSurfaceView {
  ready: boolean
  visible: boolean
  bounds: DipRect | null
  sent: LayerModelMessage[]
  focusCalls: number
  guardArms: number
  zoom: number
  events: LayerViewEvents
}

function fakeView(surface: 'menu' | 'toast', events: LayerViewEvents, id: number): FakeView {
  const keys = new EventEmitter() as unknown as LayerKeySource
  const view: FakeView = {
    surface,
    webContentsId: id,
    ready: true,
    visible: false,
    bounds: null,
    sent: [],
    focusCalls: 0,
    guardArms: 0,
    zoom: 1,
    events,
    isReady: () => view.ready,
    send: (message) => void view.sent.push(message),
    setBounds: (bounds) => void (view.bounds = bounds),
    getBounds: () => view.bounds ?? { x: 0, y: 0, width: 0, height: 0 },
    setVisible: (visible) => void (view.visible = visible),
    isVisible: () => view.visible,
    focus: () => void (view.focusCalls += 1),
    setZoomFactor: (zoom) => void (view.zoom = zoom),
    armPointerGuard: () => void (view.guardArms += 1),
    pointerGuardEndsAt: () => 0,
    keySource: () => keys,
    destroy: vi.fn()
  }
  return view
}

const ITEMS: MenuModel['items'] = [{ label: 'Ask', icon: 'message-circle-question-mark' }, { label: '', separator: true }, { label: 'Add comment', disabled: true }]

function model(revision: number, overrides: Partial<MenuModel> = {}): MenuModel {
  return { revision, initialFocus: 'first', dismissible: { esc: true, outside: true, blur: true }, items: ITEMS, ...overrides }
}

function openRequest(revision = 1, overrides: Partial<MenuModel> = {}): MenuOpenRequest {
  return { surfaceId: 'cm1', menu: model(revision, overrides), anchor: { kind: 'point', x: 100, y: 40 }, viewport: { width: 1200, height: 800 } }
}

let clock: TestClock
let menu: FakeView
let toast: FakeView
let sent: MenuLayerEvent[]
let order: string[]
let windowFocus: Mock<() => void>
let host: MenuLayerHost
let takenByLoad: boolean
let windowActive: boolean

beforeEach(() => {
  takenByLoad = false
  windowActive = true
  clock = createManualClock()
  sent = []
  order = []
  windowFocus = vi.fn(() => void order.push('focusWindow'))
  host = new MenuLayerHost({
    window: {
      isDestroyed: () => false,
      isFocused: () => windowActive,
      webContents: {
        isDestroyed: () => false,
        focus: windowFocus,
        getZoomFactor: () => 1.25,
        send: (_channel: string, event: unknown) => {
          order.push(`send:${(event as MenuLayerEvent).kind}`)
          sent.push(event as MenuLayerEvent)
        }
      }
    },
    clock,
    eventChannel: 'menu-layer:event',
    labelSupported: true,
    focusTakenByLoad: () => takenByLoad,
    createView: (surface, events) => {
      const view = fakeView(surface, events, surface === 'menu' ? 11 : 12)
      if (surface === 'menu') menu = view
      else toast = view
      return view
    }
  })
})

describe('MenuLayerHost – two views', () => {
  it('builds one menu view and one toast view, each with its own bounds', () => {
    expect(host.views().menu).toBe(menu)
    expect(host.views().toast).toBe(toast)
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    const toasts: ToastsRequest = {
      model: { revision: 1, toasts: [{ id: 't1', kind: 'error', title: 'Prompt not sent', message: 'm', actionLabel: 'Open terminal', closable: true }] },
      placement: { left: 16, bottom: 784 },
      viewport: { width: 1200, height: 800 }
    }
    host.setToasts(toasts)
    toast.events.report({ kind: 'size', revision: 1, width: 320, height: 64 })
    expect(menu.bounds).not.toEqual(toast.bounds)
    expect(menu.visible && toast.visible).toBe(true)
  })

  it('reports which layers are ready', () => {
    toast.ready = false
    expect(host.status()).toEqual({ menu: true, toast: false, label: true })
  })
})

describe('MenuLayerHost – two-phase open (QG M4)', () => {
  it('sends the model to the hidden view and shows nothing before its size arrives', () => {
    host.open(openRequest())
    expect(menu.sent).toEqual([{ surface: 'menu', model: model(1) }])
    expect(menu.visible).toBe(false)
    expect(menu.zoom).toBe(1.25)
  })

  it('places the menu at exactly its rect (CSS px × zoom, in DIP) and shows it', () => {
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    // placeMenu: right of and below the point by 8 px → { left: 108, top: 48, width: 160, height: 90 } at zoom 1.25.
    expect(menu.bounds).toEqual({ x: 135, y: 60, width: 200, height: 113 })
    expect(menu.visible).toBe(true)
    expect(sent.at(-1)).toEqual({ kind: 'shown', surfaceId: 'cm1', revision: 1, rect: { left: 108, top: 48, width: 160, height: 90 } })
  })

  it('drops a size report for an older revision', () => {
    host.open(openRequest(1))
    host.update({ surfaceId: 'cm1', menu: model(2) })
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(menu.visible).toBe(false)
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    expect(menu.visible).toBe(true)
  })

  it('fails the open when no size arrives in time, so the window falls back', () => {
    host.open(openRequest())
    clock.advance(MEASURE_TIMEOUT_MS)
    expect(sent.at(-1)).toEqual({ kind: 'dismissed', surfaceId: 'cm1', revision: 1, reason: 'failed' })
    expect(host.isMenuOpen()).toBe(false)
  })

  it('answers failed at once when the menu view is not ready', () => {
    menu.ready = false
    host.open(openRequest())
    expect(sent).toEqual([{ kind: 'dismissed', surfaceId: 'cm1', revision: 1, reason: 'failed' }])
    expect(menu.sent).toEqual([])
  })

  it('replaces an open menu with a new one', () => {
    host.open(openRequest())
    host.open({ ...openRequest(), surfaceId: 'cm2' })
    expect(sent[0]).toEqual({ kind: 'dismissed', surfaceId: 'cm1', revision: 1, reason: 'replaced' })
  })
})

describe('MenuLayerHost – focus (QG A9)', () => {
  function shown(overrides: Partial<MenuModel> = {}): void {
    host.open(openRequest(1, overrides))
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
  }

  it('focuses the menu view when it shows, never the toast view', () => {
    shown()
    expect(menu.focusCalls).toBe(1)
    host.setToasts({ model: { revision: 1, toasts: [] }, placement: { left: 16, bottom: 784 }, viewport: { width: 1200, height: 800 } })
    toast.events.report({ kind: 'size', revision: 1, width: 320, height: 1 })
    expect(toast.focusCalls).toBe(0)
  })

  it('does not focus a menu opened with no initial focus', () => {
    shown({ initialFocus: 'none' })
    expect(menu.focusCalls).toBe(0)
  })

  it('focuses the main window BEFORE it forwards a chosen item', () => {
    shown()
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    expect(order.slice(-2)).toEqual(['focusWindow', 'send:chosen'])
    expect(sent.at(-1)).toEqual({ kind: 'chosen', surfaceId: 'cm1', revision: 1, index: 0 })
  })

  it('keeps the menu open on the blur that the chosen item caused', () => {
    shown()
    menu.events.focusChanged(true)
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    menu.events.focusChanged(false)
    expect(host.isMenuOpen()).toBe(true)
  })

  it('gives the keys back to the layer when an update re-shows the menu after a chosen item (QG-8 #1)', () => {
    shown()
    menu.events.focusChanged(true)
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    menu.events.focusChanged(false)
    // The item's action was refused (Explain on a bare shell): the window keeps the menu open with a new revision.
    host.update({ surfaceId: 'cm1', menu: model(2) })
    expect(menu.focusCalls).toBe(1)
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    expect(menu.focusCalls).toBe(2)
    // Back in the layer, Escape closes the menu again.
    menu.events.focusChanged(true)
    menu.events.report({ kind: 'dismissed', revision: 2, reason: 'escape' })
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', surfaceId: 'cm1', reason: 'escape' })
    expect(host.isMenuOpen()).toBe(false)
  })

  it('does not take focus on an update when no item was chosen, nor for a menu with no initial focus', () => {
    shown()
    host.update({ surfaceId: 'cm1', menu: model(2) })
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    expect(menu.focusCalls).toBe(1)
    host.close('cm1')
    menu.focusCalls = 0
    shown({ initialFocus: 'none' })
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    host.update({ surfaceId: 'cm1', menu: model(2, { initialFocus: 'none' }) })
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    expect(menu.focusCalls).toBe(0)
  })

  it('refocuses once only: a second update after the re-show leaves focus where it is', () => {
    shown()
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    host.update({ surfaceId: 'cm1', menu: model(2) })
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    host.update({ surfaceId: 'cm1', menu: model(3) })
    menu.events.report({ kind: 'size', revision: 3, width: 160, height: 90 })
    expect(menu.focusCalls).toBe(2)
  })

  it('ignores a chosen index outside the items and a choice before the menu shows', () => {
    host.open(openRequest())
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    menu.events.report({ kind: 'size', revision: 1, width: 1, height: 1 })
    menu.events.report({ kind: 'chosen', revision: 1, index: 9 })
    expect(sent.some((event) => event.kind === 'chosen')).toBe(false)
  })

  it('returns the keys to the main window on Escape, then reports the dismissal', () => {
    shown()
    menu.events.report({ kind: 'dismissed', revision: 1, reason: 'escape' })
    expect(order.slice(-2)).toEqual(['focusWindow', 'send:dismissed'])
    expect(menu.visible).toBe(false)
    expect(menu.sent.at(-1)).toEqual({ surface: 'menu', model: null })
  })

  it('ignores Escape on a menu that is not dismissible', () => {
    shown({ dismissible: { esc: false, outside: false, blur: false } })
    menu.events.report({ kind: 'dismissed', revision: 1, reason: 'escape' })
    expect(host.isMenuOpen()).toBe(true)
  })

  it('hands focus back to the main window when a click focused the toast view', () => {
    toast.events.focusChanged(true)
    expect(windowFocus).toHaveBeenCalledTimes(1)
  })
})

describe('MenuLayerHost – keys', () => {
  it('answers the menu view\'s keys for the window\'s browser keys, and none once destroyed', () => {
    expect(host.menuKeySource()).toBe(menu.keySource())
    expect(host.menuKeySource()).not.toBeNull()
    host.destroy()
    expect(host.menuKeySource()).toBeNull()
  })
})

describe('MenuLayerHost – closing', () => {
  function shown(): void {
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    menu.events.focusChanged(true)
  }

  it('closes the menu when the layer loses focus, without taking focus back', () => {
    shown()
    windowFocus.mockClear()
    menu.events.focusChanged(false)
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', reason: 'outside' })
    expect(windowFocus).not.toHaveBeenCalled()
  })

  it('#530: keeps the menu and takes the keys back when a page loading a new document took them – a save reloaded the preview under it', () => {
    shown()
    const before = menu.focusCalls
    takenByLoad = true
    menu.events.focusChanged(false)
    expect(sent.some((event) => event.kind === 'dismissed')).toBe(false)
    expect(menu.focusCalls).toBe(before + 1)
    expect(host.isMenuOpen()).toBe(true)
    // Back in the layer, a real move away still closes it.
    menu.events.focusChanged(true)
    takenByLoad = false
    menu.events.focusChanged(false)
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', reason: 'outside' })
  })

  it('gives the main window the keys when the window closes a menu the layer still holds them in (Ctrl/Cmd+L, a page change)', () => {
    shown()
    windowFocus.mockClear()
    host.close('cm1')
    expect(windowFocus).toHaveBeenCalledOnce()
    expect(menu.visible).toBe(false)
    expect(sent.some((event) => event.kind === 'dismissed')).toBe(false)
  })

  it('leaves focus alone when the window closes a menu whose layer no longer holds the keys (a chosen item moved them)', () => {
    shown()
    menu.events.report({ kind: 'chosen', revision: 1, index: 0 })
    menu.events.focusChanged(false)
    windowFocus.mockClear()
    host.close('cm1')
    expect(windowFocus).not.toHaveBeenCalled()
  })

  it('#530 M3: a menu laid out while another app is active shows without taking the keys, and takes them when the window is focused again', () => {
    windowActive = false
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(sent.at(-1)).toMatchObject({ kind: 'shown' })
    const before = menu.focusCalls
    windowActive = true
    host.windowFocused()
    expect(menu.focusCalls).toBe(before + 1)
    // Once only: a later window focus with the menu already focused does nothing.
    host.windowFocused()
    expect(menu.focusCalls).toBe(before + 1)
  })

  it('closes the menu when the window loses focus', () => {
    shown()
    host.windowBlurred()
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', reason: 'blur' })
  })

  it('closes a menu still being laid out when the window loses focus: it never shows, so its focus never raises the window', () => {
    host.open(openRequest())
    host.windowBlurred()
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', reason: 'blur' })
    const focusBefore = menu.focusCalls
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(menu.focusCalls).toBe(focusBefore)
    expect(host.isMenuOpen()).toBe(false)
  })

  it('takes a page press while a menu is open: closes the menu and the press is dropped', () => {
    expect(host.pagePress()).toBe(false)
    shown()
    expect(host.pagePress()).toBe(true)
    expect(host.isMenuOpen()).toBe(false)
    expect(sent.at(-1)).toMatchObject({ kind: 'dismissed', reason: 'outside' })
  })

  it('hides without an event when the main window closes the menu', () => {
    shown()
    const before = sent.length
    host.close('other')
    expect(host.isMenuOpen()).toBe(true)
    host.close('cm1')
    expect(host.isMenuOpen()).toBe(false)
    expect(sent.length).toBe(before)
  })

  it('fails an open menu when the layer process goes', () => {
    shown()
    menu.ready = false
    menu.events.readyChanged(false)
    expect(sent.some((event) => event.kind === 'dismissed' && event.reason === 'failed')).toBe(true)
    expect(sent.at(-1)).toEqual({ kind: 'status', status: { menu: false, toast: true, label: true } })
  })
})

describe('MenuLayerHost – the main window\'s page reloads or crashes (QG-6 layer lifecycle)', () => {
  it('hides the open menu and the toasts, with no event to a page that is going', () => {
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    host.setToasts({
      model: { revision: 1, toasts: [{ id: 't1', kind: 'error', title: 'Prompt not sent', message: 'm', closable: true }] },
      placement: { left: 16, bottom: 784 },
      viewport: { width: 1200, height: 800 }
    })
    toast.events.report({ kind: 'size', revision: 1, width: 320, height: 64 })
    expect(menu.visible && toast.visible).toBe(true)
    const events = sent.length

    host.hideAll()

    expect(menu.visible).toBe(false)
    expect(toast.visible).toBe(false)
    expect(menu.sent.at(-1)).toEqual({ surface: 'menu', model: null })
    expect(toast.sent.at(-1)).toEqual({ surface: 'toast', model: null })
    expect(host.isMenuOpen()).toBe(false)
    expect(sent).toHaveLength(events)
  })

  it('is harmless with nothing shown, and after the host is destroyed', () => {
    expect(() => host.hideAll()).not.toThrow()
    host.destroy()
    expect(() => host.hideAll()).not.toThrow()
  })
})

describe('MenuLayerHost – clickjacking guard (QG SEC-6)', () => {
  it('arms the pointer guard on every show and every changed item set', () => {
    host.open(openRequest(1))
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(menu.guardArms).toBe(1)
    host.update({ surfaceId: 'cm1', menu: model(2) })
    menu.events.report({ kind: 'size', revision: 2, width: 160, height: 90 })
    expect(menu.guardArms).toBe(2)
  })

  it('arms the toast view guard when the set of toasts changes, not on a re-send of the same set', () => {
    const request = (revision: number, ids: string[]): ToastsRequest => ({
      model: { revision, toasts: ids.map((id) => ({ id, kind: 'info' as const, title: id, message: '', closable: true })) },
      placement: { left: 16, bottom: 784 },
      viewport: { width: 1200, height: 800 }
    })
    host.setToasts(request(1, ['a']))
    host.setToasts(request(2, ['a']))
    expect(toast.guardArms).toBe(1)
    host.setToasts(request(3, ['a', 'b']))
    expect(toast.guardArms).toBe(2)
  })
})

describe('MenuLayerHost – toasts (QG M2, M3)', () => {
  it('draws the stack from its bottom-left corner and forwards its action and close', () => {
    host.setToasts({
      model: { revision: 4, toasts: [{ id: 't1', kind: 'error', title: 'Prompt not sent', message: 'x', closable: true }] },
      placement: { left: 16, bottom: 784 },
      viewport: { width: 1200, height: 800 }
    })
    toast.events.report({ kind: 'size', revision: 4, width: 320, height: 64 })
    expect(toast.bounds).toEqual({ x: 20, y: 900, width: 400, height: 80 })
    toast.events.report({ kind: 'toastAction', id: 't1' })
    toast.events.report({ kind: 'toastClosed', id: 't1' })
    expect(sent.slice(-2)).toEqual([
      { kind: 'toastAction', id: 't1' },
      { kind: 'toastClosed', id: 't1' }
    ])
    expect(windowFocus).not.toHaveBeenCalled()
  })

  it('hides the toast view on a null model', () => {
    host.setToasts({ model: { revision: 1, toasts: [] }, placement: { left: 16, bottom: 784 }, viewport: { width: 1200, height: 800 } })
    toast.events.report({ kind: 'size', revision: 1, width: 10, height: 10 })
    host.setToasts({ model: null })
    expect(toast.visible).toBe(false)
    expect(toast.sent.at(-1)).toEqual({ surface: 'toast', model: null })
  })
})

describe('MenuLayerHost – window closing (quit stalled on Linux, #530 test phase)', () => {
  /** An app window as Electron's is once destroyed: reading its `webContents` throws. */
  function closableHost(): { host: MenuLayerHost; views: { menu: FakeView; toast: FakeView }; close: () => void; send: Mock } {
    let destroyed = false
    const send = vi.fn()
    const contents = { isDestroyed: () => destroyed, focus: vi.fn(), getZoomFactor: () => 1, send }
    const views = {} as { menu: FakeView; toast: FakeView }
    const closing = new MenuLayerHost({
      window: {
        isDestroyed: () => destroyed,
        isFocused: () => !destroyed,
        get webContents() {
          if (destroyed) throw new TypeError('Object has been destroyed')
          return contents
        }
      },
      clock,
      eventChannel: 'menu-layer:event',
      labelSupported: true,
      createView: (surface, events) => (views[surface === 'menu' ? 'menu' : 'toast'] = fakeView(surface, events, surface === 'menu' ? 21 : 22))
    })
    return { host: closing, views, close: () => void (destroyed = true), send }
  }

  it('a view reporting "not ready" while the host tears down after the window closed neither throws nor sends', () => {
    const { host: closing, views, close, send } = closableHost()
    ;(views.menu.destroy as Mock).mockImplementation(() => views.menu.events.readyChanged(false))
    ;(views.toast.destroy as Mock).mockImplementation(() => views.toast.events.readyChanged(false))
    close()
    expect(() => closing.destroy()).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('a report that arrives after the window is gone, before the host is torn down, neither throws nor sends', () => {
    const { host: closing, views, close, send } = closableHost()
    closing.open(openRequest())
    close()
    expect(() => views.menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })).not.toThrow()
    expect(() => views.menu.events.readyChanged(false)).not.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('MenuLayerHost – menu bounds for the Select outline (UAT U12)', () => {
  it('reports the shown menu\'s bounds and tells watchers when it shows and hides', () => {
    const listener = vi.fn()
    const off = host.watchMenuBounds(listener)
    host.open(openRequest())
    expect(host.menuBounds()).toBeNull()
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(host.menuBounds()).toEqual(menu.bounds)
    expect(listener).toHaveBeenCalledTimes(1)
    host.close(openRequest().surfaceId)
    expect(host.menuBounds()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
    off()
    host.open(openRequest())
    menu.events.report({ kind: 'size', revision: 1, width: 160, height: 90 })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
