// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { CdpRefusedError, checkCdpCommand } from '../cdp/cdpAllowList'
import { OUTLINE_PROBE_METHOD } from '../cdp/cdpOutlineSupport'
import { ENGINE_OUTLINE_WIDTH, PickEngineOutline, rgbaOf } from './pickEngineOutline'
import { OUTLINE_COLOURS } from './pickOutlineColours'

interface Sent {
  method: string
  params: unknown
  sessionKey: string
}

/** A sender that checks every command against the real tab allow-list, as `BrowserCdpSession.send` does. */
function sender(engine: 'patched' | 'stock' | 'off' = 'patched') {
  const sent: Sent[] = []
  const call = vi.fn((method: string, params: unknown, sessionKey: string): Promise<unknown> => {
    try {
      if (engine === 'off') throw new CdpRefusedError(method, 'pick mode is off')
      checkCdpCommand('tab', method, params)
    } catch (error) {
      return Promise.reject(error)
    }
    sent.push({ method, params, sessionKey })
    if (engine === 'stock' && method.startsWith('Overlay.') && method.includes('Persistent')) return Promise.reject(new Error(`'${method}' wasn't found`))
    return Promise.resolve({})
  })
  return { call, sent }
}

const node = (id: number, sessionKey = '') => ({ sessionKey, backendNodeId: id, frameId: 'top' })

describe('PickEngineOutline (engine plan A6): Select mode outlines drawn by the engine', () => {
  beforeEach(() => vi.clearAllMocks())

  it('G-24 sets the hover outline through the allow-list with pinned parameters: backendNodeId, the token line colour, 2 DIP, no fill, no bubble', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    expect(await engine.show('hover', node(7), OUTLINE_COLOURS.line)).toBe(true)
    const set = s.sent.find((c) => c.method === 'Overlay.setPersistentOutline')
    expect(set).toEqual({
      method: 'Overlay.setPersistentOutline',
      params: { outlineId: 'hover', backendNodeId: 7, style: { color: { r: 0x76, g: 0x80, b: 0xff, a: 1 }, width: ENGINE_OUTLINE_WIDTH } },
      sessionKey: ''
    })
    expect(Object.keys((set!.params as { style: object }).style).sort()).toEqual(['color', 'width'])
    expect(engine.state).toEqual({ support: 'present', hover: { node: node(7), line: OUTLINE_COLOURS.line, bubble: null }, selected: null, hidden: false })
    expect(engine.drawing).toBe(true)
  })

  it('G-24 paints the "…" badge with the outline when given one, through the allow-list; a changed or dropped badge is sent again', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    const badge = { offsetX: 104, offsetY: -28.5, size: 24, body: '#7680ff', ink: '#101010' }
    const sets = () => s.sent.filter((c) => c.method === 'Overlay.setPersistentOutline').map((c) => (c.params as { bubble?: object }).bubble)
    expect(await engine.show('hover', node(7), '#7680ff', badge)).toBe(true)
    await engine.show('hover', node(7), '#7680ff', { ...badge })
    expect(sets()).toEqual([{ offsetX: 104, offsetY: -28.5, size: 24, color: { r: 0x76, g: 0x80, b: 0xff, a: 1 }, dotColor: { r: 16, g: 16, b: 16, a: 1 } }])
    await engine.show('hover', node(7), '#7680ff', { ...badge, offsetY: 64 })
    await engine.show('hover', node(7), '#7680ff')
    expect(sets()).toHaveLength(3)
    expect(sets().at(-1)).toBeUndefined()
  })

  it('asks the engine once per session, and draws the same outline only once', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('hover', node(7), '#7680ff')
    await engine.show('hover', node(7), '#7680ff')
    await engine.show('selected', node(7), '#7680ff')
    expect(s.sent.map((c) => c.method)).toEqual([OUTLINE_PROBE_METHOD, 'Overlay.setPersistentOutline', 'Overlay.setPersistentOutline'])
  })

  it('stock Electron (no fix 4): "method not found" – nothing is drawn, the caller keeps its fallback', async () => {
    const s = sender('stock')
    const engine = new PickEngineOutline(s)
    expect(await engine.show('hover', node(7), '#7680ff')).toBe(false)
    expect(engine.state.support).toBe('missing')
    expect(engine.drawing).toBe(false)
    expect(s.sent.map((c) => c.method)).toEqual([OUTLINE_PROBE_METHOD])
  })

  it('outside pick mode the check is refused: nothing drawn, no rejection', async () => {
    const engine = new PickEngineOutline(sender('off'))
    await expect(engine.available()).resolves.toBe(false)
    await expect(engine.show('selected', node(3), '#7680ff')).resolves.toBe(false)
  })

  it('forced colours: the outline takes the line it is given (the system highlight), and a colour that is not #rrggbb draws nothing', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('hover', node(7), '#ff00ff')
    expect((s.sent.at(-1)!.params as { style: { color: unknown } }).style.color).toEqual({ r: 255, g: 0, b: 255, a: 1 })
    expect(await engine.show('hover', node(8), 'highlight')).toBe(false)
    expect(rgbaOf('#7680FF')).toEqual({ r: 118, g: 128, b: 255, a: 1 })
    expect(rgbaOf('#7680ff80')).toBeNull()
  })

  it('moves an outline to another frame target: it is cleared on the session it was on', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('hover', node(7), '#7680ff')
    await engine.show('hover', node(3, 'S1'), '#7680ff')
    expect(s.sent.filter((c) => c.method === 'Overlay.clearPersistentOutlines' && c.params !== undefined)).toEqual([
      { method: 'Overlay.clearPersistentOutlines', params: { outlineId: 'hover' }, sessionKey: '' }
    ])
  })

  it('a capture stops the painting on every session with an outline, an outline set meanwhile is hidden first, and reveal paints them again', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('selected', node(7), '#7680ff')
    await engine.conceal()
    expect(engine.state.hidden).toBe(true)
    await engine.show('hover', node(3, 'S1'), '#7680ff')
    const hidden = s.sent.filter((c) => c.method === 'Overlay.setPersistentOutlinesHidden')
    expect(hidden).toEqual([
      { method: 'Overlay.setPersistentOutlinesHidden', params: { hidden: true }, sessionKey: '' },
      { method: 'Overlay.setPersistentOutlinesHidden', params: { hidden: true }, sessionKey: 'S1' }
    ])
    // The hide on S1 went out before the outline set there.
    const order = s.sent.filter((c) => c.sessionKey === 'S1').map((c) => c.method)
    expect(order).toEqual(['Overlay.setPersistentOutlinesHidden', 'Overlay.setPersistentOutline'])
    engine.reveal()
    expect(engine.state.hidden).toBe(false)
    expect(s.sent.filter((c) => c.method === 'Overlay.setPersistentOutlinesHidden' && (c.params as { hidden: boolean }).hidden === false).map((c) => c.sessionKey).sort()).toEqual(['', 'S1'])
    engine.reveal()
    expect(s.sent.filter((c) => c.method === 'Overlay.setPersistentOutlinesHidden')).toHaveLength(4)
  })

  it('conceal waits until a hover cleared just before is gone too, or the picture could still show it', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('hover', node(7), '#7680ff')
    let answer = (): void => undefined
    s.call.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({}))))
    engine.clear('hover')
    let concealed = false
    const done = engine.conceal().then(() => (concealed = true))
    await new Promise((resolve) => setImmediate(resolve))
    expect(s.call.mock.calls.slice(-2).map(([method]) => method)).toEqual(['Overlay.clearPersistentOutlines', 'Overlay.setPersistentOutlinesHidden'])
    expect(concealed).toBe(false)
    answer()
    await done
    expect(concealed).toBe(true)
  })

  it('end clears every outline and lifts the hiding – even after a new document made it forget what it drew', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    await engine.show('selected', node(7), '#7680ff')
    await engine.conceal()
    engine.forget()
    expect(engine.state.selected).toBeNull()
    await engine.end()
    expect(s.sent.filter((c) => c.method === 'Overlay.setPersistentOutlinesHidden').at(-1)).toEqual({
      method: 'Overlay.setPersistentOutlinesHidden',
      params: { hidden: false },
      sessionKey: ''
    })
    expect(s.sent.at(-1)).toEqual({ method: 'Overlay.clearPersistentOutlines', params: {}, sessionKey: '' })
    expect(engine.state).toMatchObject({ hover: null, selected: null, hidden: false })
  })

  it('clear takes one outline away, and a clear of none sends nothing', async () => {
    const s = sender()
    const engine = new PickEngineOutline(s)
    engine.clear('hover')
    await engine.show('selected', node(7), '#7680ff')
    engine.clear('selected')
    engine.clear('selected')
    expect(s.sent.filter((c) => c.method === 'Overlay.clearPersistentOutlines' && c.params !== undefined)).toEqual([
      { method: 'Overlay.clearPersistentOutlines', params: { outlineId: 'selected' }, sessionKey: '' }
    ])
  })

  it('a refused set is not recorded as drawn', async () => {
    const s = sender()
    s.call.mockImplementation((method: string) => (method === 'Overlay.setPersistentOutline' ? Promise.reject(new Error('gone')) : Promise.resolve({})))
    const engine = new PickEngineOutline(s)
    expect(await engine.show('hover', node(7), '#7680ff')).toBe(false)
    expect(engine.state.hover).toBeNull()
  })
})
