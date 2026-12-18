// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's preload (#530 slice 12, QG SEC-5): exactly three calls,
 * on the layer's own channels, and nothing of `window.api`.
 */
import { describe, expect, it, vi } from 'vitest'
import { MENU_LAYER_CHANNELS } from '../shared/ipc/menu-layer-channels'

const { exposed, send, on } = vi.hoisted(() => ({
  exposed: new Map<string, unknown>(),
  send: vi.fn(),
  on: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (key: string, value: unknown) => exposed.set(key, value) },
  ipcRenderer: { send, on, invoke: vi.fn() }
}))

import { LAYER_MODEL_CHANNEL, LAYER_READY_CHANNEL, LAYER_REPORT_CHANNEL } from './menuLayer'

describe('menuLayer preload', () => {
  it('exposes only menuLayerApi, with its three calls', () => {
    expect([...exposed.keys()]).toEqual(['menuLayerApi'])
    expect(Object.keys(exposed.get('menuLayerApi') as object).sort()).toEqual(['onModel', 'ready', 'report'])
  })

  it('uses the canonical channel names', () => {
    expect(LAYER_READY_CHANNEL).toBe(MENU_LAYER_CHANNELS.LAYER_READY)
    expect(LAYER_MODEL_CHANNEL).toBe(MENU_LAYER_CHANNELS.LAYER_MODEL)
    expect(LAYER_REPORT_CHANNEL).toBe(MENU_LAYER_CHANNELS.LAYER_REPORT)
  })

  it('sends ready and reports, and hands the page only the model', () => {
    const api = exposed.get('menuLayerApi') as { ready(): void; report(r: object): void; onModel(cb: (m: unknown) => void): void }
    api.ready()
    api.report({ kind: 'size', revision: 1, width: 1, height: 1 })
    expect(send).toHaveBeenNthCalledWith(1, LAYER_READY_CHANNEL)
    expect(send).toHaveBeenNthCalledWith(2, LAYER_REPORT_CHANNEL, { kind: 'size', revision: 1, width: 1, height: 1 })
    const got = vi.fn()
    api.onModel(got)
    const listener = on.mock.calls[0][1] as (event: unknown, message: unknown) => void
    listener({ sender: 'not for the page' }, { surface: 'menu', model: null })
    expect(got).toHaveBeenCalledWith({ surface: 'menu', model: null })
  })

  it('never reaches a global app channel', () => {
    const source = Object.values(MENU_LAYER_CHANNELS).filter((c) => !c.startsWith('menu-layer:layer-'))
    for (const call of send.mock.calls) expect(source).not.toContain(call[0])
  })
})
