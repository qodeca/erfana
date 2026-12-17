// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The main window's menu-layer channels (#530 slice 12 step 6, QG SEC-5):
 * only a trusted MAIN window reaches its own layer, payloads are strict, and
 * nothing throws.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handles, ons, logger } = vi.hoisted(() => ({
  handles: new Map<string, (...args: unknown[]) => unknown>(),
  ons: new Map<string, (...args: unknown[]) => unknown>(),
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
vi.mock('../services/LoggingService', () => ({ logger }))
vi.mock('./registry', () => ({
  registerHandle: (c: string, l: (...a: unknown[]) => unknown) => handles.set(c, l),
  registerOn: (c: string, l: (...a: unknown[]) => unknown) => ons.set(c, l)
}))
vi.mock('./senderValidation', () => ({ isTrustedSender: () => true }))

import { MENU_LAYER_CHANNELS } from '../../shared/ipc/menu-layer-channels'
import type { MenuOpenRequest } from '../../shared/ipc/menu-layer-schema'
import { registerAppWebContents, type AppWindowKind } from './appWebContents'
import { MENU_LAYER_HANDLER_CHANNELS, registerMenuLayerHandlers } from './menu-layer-handlers'
import type { MenuLayerHost } from '../services/menuLayer/MenuLayerHost'

const C = MENU_LAYER_CHANNELS
let nextId = 500

function sender(kind: AppWindowKind | null) {
  const contents = { id: nextId++, isDestroyed: () => false, once: () => undefined }
  if (kind !== null) registerAppWebContents(contents, kind)
  return { sender: contents, senderFrame: { parent: null, url: 'file:///x/renderer/index.html' } }
}

const OPEN: MenuOpenRequest = {
  surfaceId: 'cm1',
  menu: { revision: 1, initialFocus: 'first', dismissible: { esc: true, outside: true, blur: true }, items: [{ label: 'Ask' }] },
  anchor: { kind: 'point', x: 1, y: 2 },
  viewport: { width: 800, height: 600 }
}

const host = {
  open: vi.fn(),
  update: vi.fn(),
  close: vi.fn(),
  setToasts: vi.fn(),
  status: vi.fn(() => ({ menu: true, toast: true, label: false }))
}
const find = { set: vi.fn() }
let trusted = true

beforeEach(() => {
  handles.clear()
  ons.clear()
  vi.clearAllMocks()
  trusted = true
  registerMenuLayerHandlers({ hostOf: () => host as unknown as MenuLayerHost, findOf: () => find, isTrustedSender: () => trusted })
})

describe('menu-layer handlers', () => {
  it('forwards a valid find request to the sender window’s find layer, and refuses the rest', () => {
    const request = {
      model: { revision: 1, text: 'cat', selection: [3, 3], placeholder: 'Search...', toggles: [], count: '1 of 4', canStep: true, focus: 'field' },
      placement: { right: 900, top: 120 },
      viewport: { width: 1200, height: 800 }
    }
    ons.get(C.FIND)!(sender('main'), request)
    expect(find.set).toHaveBeenLastCalledWith(request)
    ons.get(C.FIND)!(sender('main'), { model: null })
    expect(find.set).toHaveBeenLastCalledWith({ model: null })
    ons.get(C.FIND)!(sender('main'), { ...request, model: { ...request.model, html: '<b>' } })
    ons.get(C.FIND)!(sender('main'), { ...request, model: { ...request.model, text: 'x'.repeat(1001) } })
    ons.get(C.FIND)!(sender('browserPopup'), request)
    trusted = false
    ons.get(C.FIND)!(sender('main'), request)
    expect(find.set).toHaveBeenCalledTimes(2)
  })

  it('registers exactly its six channels, none of them a layer view channel', () => {
    expect([...ons.keys(), ...handles.keys()].sort()).toEqual([...MENU_LAYER_HANDLER_CHANNELS].sort())
    expect([...ons.keys(), ...handles.keys()]).not.toContain(C.LAYER_REPORT)
    expect([...ons.keys(), ...handles.keys()]).not.toContain(C.LAYER_READY)
  })

  it('forwards a valid open from the main window to its own layer', () => {
    ons.get(C.OPEN)!(sender('main'), OPEN)
    expect(host.open).toHaveBeenCalledWith(OPEN)
    ons.get(C.UPDATE)!(sender('main'), { surfaceId: 'cm1', menu: OPEN.menu })
    ons.get(C.CLOSE)!(sender('main'), { surfaceId: 'cm1' })
    ons.get(C.TOASTS)!(sender('main'), { model: null })
    expect(host.update).toHaveBeenCalled()
    expect(host.close).toHaveBeenCalledWith('cm1')
    expect(host.setToasts).toHaveBeenCalledWith({ model: null })
  })

  it.each<AppWindowKind | null>(['screenshotOverlay', 'browserPopup', null])('refuses a %s sender', (kind) => {
    ons.get(C.OPEN)!(sender(kind), OPEN)
    expect(host.open).not.toHaveBeenCalled()
    expect(handles.get(C.STATUS)!(sender(kind))).toEqual({ menu: false, toast: false, label: false })
    expect(logger.warn).toHaveBeenCalledWith('Rejected a menu-layer request from an untrusted sender', { channel: expect.any(String) })
  })

  it('refuses an untrusted main-kind sender', () => {
    trusted = false
    ons.get(C.OPEN)!(sender('main'), OPEN)
    expect(host.open).not.toHaveBeenCalled()
  })

  it('refuses a malformed or oversized payload whole', () => {
    ons.get(C.OPEN)!(sender('main'), { ...OPEN, extra: 1 })
    ons.get(C.OPEN)!(sender('main'), { ...OPEN, menu: { ...OPEN.menu, items: [{ label: 'x'.repeat(201) }] } })
    ons.get(C.OPEN)!(sender('main'), { ...OPEN, menu: { ...OPEN.menu, items: [{ label: 'x', icon: '<svg onload=1>' }] } })
    expect(host.open).not.toHaveBeenCalled()
  })

  it('answers the status of the sender window', () => {
    expect(handles.get(C.STATUS)!(sender('main'))).toEqual({ menu: true, toast: true, label: false })
  })

  it('never throws when the layer does', () => {
    host.open.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(() => ons.get(C.OPEN)!(sender('main'), OPEN)).not.toThrow()
  })
})
