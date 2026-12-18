// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The find layer (owner UAT, 2026-12-16): the bar is placed on the page's
 * top-right corner only once its size is known, never keeps the keyboard, and
 * says `failed` whenever it cannot draw, so the window draws its own bar.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { createManualClock, type TestClock } from '../../../shared/clock'
import type { FindRequest, LayerModelMessage, MenuLayerEvent } from '../../../shared/ipc/menu-layer-schema'
import type { DipRect, LayerSurfaceView, LayerViewEvents } from './layerView'
import { FindLayer } from './FindLayer'
import { MEASURE_TIMEOUT_MS } from './MenuLayerHost'

interface FakeView extends LayerSurfaceView {
  ready: boolean
  visible: boolean
  bounds: DipRect | null
  sent: LayerModelMessage[]
  guardArms: number
  zoom: number
}

function fakeView(): FakeView {
  const view: FakeView = {
    surface: 'find',
    webContentsId: 13,
    ready: true,
    visible: false,
    bounds: null,
    sent: [],
    guardArms: 0,
    zoom: 1,
    isReady: () => view.ready,
    send: (message) => void view.sent.push(message),
    setBounds: (bounds) => void (view.bounds = bounds),
    getBounds: () => view.bounds ?? { x: 0, y: 0, width: 0, height: 0 },
    setVisible: (visible) => void (view.visible = visible),
    isVisible: () => view.visible,
    focus: vi.fn(),
    setZoomFactor: (zoom) => void (view.zoom = zoom),
    armPointerGuard: () => void (view.guardArms += 1),
    pointerGuardEndsAt: () => 0,
    keySource: () => null,
    destroy: vi.fn()
  }
  return view
}

function request(revision = 1, right = 900, top = 120): Extract<FindRequest, { model: object }> {
  return {
    model: { revision, text: 'cat', selection: [3, 3], placeholder: 'Search...', toggles: [], count: '1 of 4', canStep: true, focus: 'field' },
    placement: { right, top },
    viewport: { width: 1200, height: 800 }
  }
}

let clock: TestClock
let view: FakeView
let events: LayerViewEvents
let sent: MenuLayerEvent[]
let order: string[]
let windowFocus: Mock<() => void>
let layer: FindLayer

beforeEach(() => {
  clock = createManualClock()
  sent = []
  order = []
  windowFocus = vi.fn(() => void order.push('focusWindow'))
  layer = new FindLayer({
    window: {
      isDestroyed: () => false,
      isFocused: () => true,
      webContents: {
        isDestroyed: () => false,
        focus: windowFocus,
        getZoomFactor: () => 2,
        send: (_channel: string, event: unknown) => {
          order.push(`send:${(event as MenuLayerEvent).kind}`)
          sent.push(event as MenuLayerEvent)
        }
      }
    },
    clock,
    eventChannel: 'menu-layer:event',
    createView: (viewEvents) => {
      events = viewEvents
      view = fakeView()
      return view
    }
  })
})

describe('FindLayer', () => {
  it('lays the bar out hidden, then places its top-right corner and shows it once the size is known', () => {
    layer.set(request())
    expect(view.visible).toBe(false)
    expect(view.zoom).toBe(2)
    expect(view.bounds).toEqual({ x: 0, y: 0, width: 2400, height: 1600 })
    expect(view.sent).toEqual([{ surface: 'find', model: request().model }])
    events.report({ kind: 'size', revision: 1, width: 400, height: 40 })
    // CSS px at the window's zoom of 2: left = 900 - 400.
    expect(view.bounds).toEqual({ x: 1000, y: 240, width: 800, height: 80 })
    expect(view.visible).toBe(true)
    expect(view.guardArms).toBe(1)
    expect(sent).toEqual([{ kind: 'find', state: 'shown' }])
  })

  it('drops a size for an older model, and follows a later model or corner without a second show', () => {
    layer.set(request(1))
    layer.set(request(2, 700, 60))
    events.report({ kind: 'size', revision: 1, width: 400, height: 40 })
    expect(view.visible).toBe(false)
    events.report({ kind: 'size', revision: 2, width: 400, height: 40 })
    expect(view.bounds).toEqual({ x: 600, y: 120, width: 800, height: 80 })
    layer.set(request(3, 800, 60))
    events.report({ kind: 'size', revision: 3, width: 420, height: 40 })
    expect(view.bounds).toEqual({ x: 760, y: 120, width: 840, height: 80 })
    expect(sent).toEqual([{ kind: 'find', state: 'shown' }])
    expect(view.guardArms).toBe(1)
  })

  it('says failed when the view is not ready, gives no size in time, or its page goes', () => {
    view.ready = false
    layer.set(request())
    expect(sent).toEqual([{ kind: 'find', state: 'failed' }])
    view.ready = true
    layer.set(request(2))
    clock.advance(MEASURE_TIMEOUT_MS)
    expect(sent).toHaveLength(2)
    expect(view.visible).toBe(false)
    layer.set(request(3))
    events.report({ kind: 'size', revision: 3, width: 400, height: 40 })
    clock.advance(MEASURE_TIMEOUT_MS)
    events.readyChanged(false)
    expect(sent.map((event) => (event.kind === 'find' ? event.state : event.kind))).toEqual(['failed', 'failed', 'shown', 'failed'])
    expect(view.visible).toBe(false)
  })

  it('hands the keys back to the window before a press is forwarded, and whenever the view takes focus', () => {
    layer.set(request())
    events.report({ kind: 'findAction', control: 'next' })
    expect(sent).toEqual([])
    events.report({ kind: 'size', revision: 1, width: 400, height: 40 })
    order.length = 0
    events.report({ kind: 'findAction', control: 'next' })
    expect(order).toEqual(['focusWindow', 'send:findAction'])
    expect(sent.at(-1)).toEqual({ kind: 'findAction', control: 'next' })
    events.focusChanged(true)
    expect(windowFocus).toHaveBeenCalledTimes(2)
    expect(view.focus).not.toHaveBeenCalled()
  })

  it('hides with no event when the window asks or its page goes, and ignores reports after', () => {
    layer.set(request())
    events.report({ kind: 'size', revision: 1, width: 400, height: 40 })
    sent.length = 0
    layer.set({ model: null })
    expect(view.visible).toBe(false)
    expect(view.sent.at(-1)).toEqual({ surface: 'find', model: null })
    events.report({ kind: 'findAction', control: 'close' })
    events.report({ kind: 'size', revision: 1, width: 400, height: 40 })
    expect(sent).toEqual([])
    expect(view.visible).toBe(false)
    layer.destroy()
    layer.set(request(2))
    expect(view.destroy).toHaveBeenCalledTimes(1)
    expect(view.sent.at(-1)).toEqual({ surface: 'find', model: null })
  })
})
