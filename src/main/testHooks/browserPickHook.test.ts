// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'

const { setTimeoutSpy } = vi.hoisted(() => ({ setTimeoutSpy: vi.fn((cb: () => void) => (cb(), 1)) }))
vi.mock('../utils/mainClock', () => ({ mainClock: { now: () => Date.UTC(2026, 10, 10), setTimeout: setTimeoutSpy } }))

import type { BrowserRuntime } from '../services/browser/browserAppSetup'
import { PickBench, PickFaults } from '../services/browser/pick/pickSupport'
import { BAND_DRAW_RECORDS, createBrowserPickTestHook, SEND_ORDER_RECORDS } from './browserPickHook'

function runtime() {
  const tab = { id: 'browser-tab-1', contents: { capturePage: vi.fn(async () => ({ toPNG: () => Buffer.from('png bytes') })) } }
  const capture = {
    id: 'c'.repeat(32),
    index: 2,
    firstIndex: 3,
    summary: () => ({ name: 'span#a' }),
    afterNavigation: null,
    written: ['a.md'],
    moment: { pickPoint: { x: 1, y: 2 } }
  }
  const pick = {
    highlight: {
      record: { label: 'span#a 1 × 1', box: { x: 0, y: 0, width: 1, height: 1 }, node: { sessionKey: '', backendNodeId: 5, frameId: 'top' } } as unknown,
      band: null as unknown,
      engine: undefined as unknown
    },
    attachedTargets: () => [{ sessionKey: '', targetId: 't', type: 'page', url: 'u' }],
    isActive: true,
    isFrozen: false,
    freeze: { isPaused: false, isFrozen: false },
    hold: { holdsPointer: false, isOn: false },
    selected: { target: null as unknown },
    capture: capture as unknown
  }
  const expire = vi.fn(async () => ['old.md'])
  const picks = {
    forTab: vi.fn(() => pick as unknown),
    faults: new PickFaults(),
    bench: new PickBench(),
    store: { expire },
    bandDrawn: null as ((tabId: string, box: unknown, state: { strips: readonly unknown[] }) => void) | null,
    cdpSent: null as ((tabId: string, method: string, sessionKey: string) => void) | null
  }
  const rt = { tabs: { list: () => [tab] }, picks } as unknown as BrowserRuntime
  return { rt, pick, picks, expire }
}

describe('createBrowserPickTestHook', () => {
  it('engine plan A6: reads what the engine’s own outlines draw as a copy, and null without them', () => {
    const { rt, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(hook.engineOutline('browser-tab-1')).toBeNull()
    const state = { support: 'present', hover: { node: { sessionKey: '', backendNodeId: 5, frameId: 'top' }, line: '#7680ff' }, selected: null, hidden: true }
    pick.highlight.engine = { state }
    const read = hook.engineOutline('browser-tab-1')
    expect(read).toEqual(state)
    expect(read).not.toBe(state)
  })

  it('reads the highlight Erfana asked for, the targets and the pick state', () => {
    const { rt, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(hook.highlight('browser-tab-1')).toEqual({ label: 'span#a 1 × 1', box: { x: 0, y: 0, width: 1, height: 1 }, sessionKey: '', backendNodeId: 5, frameId: 'top' })
    expect(hook.attachedTargets('browser-tab-1')).toEqual([{ sessionKey: '', targetId: 't', type: 'page', url: 'u' }])
    expect(hook.state('browser-tab-1')).toEqual({
      active: true,
      frozen: false,
      held: false,
      capture: { id: 'c'.repeat(32), index: 2, firstIndex: 3, summary: { name: 'span#a' }, afterNavigation: null, written: ['a.md'], pickPoint: { x: 1, y: 2 } }
    })
    pick.highlight.record = null
    pick.capture = null
    expect(hook.highlight('browser-tab-1')).toBeNull()
    expect(hook.state('browser-tab-1').capture).toBeNull()
  })

  it('says the outlined element is the selected one only when both name the same node, as a confirm key decides', () => {
    const { rt, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    // Nothing selected: a confirm key selects.
    expect(hook.selectedIsOutlined('browser-tab-1')).toBe(false)
    pick.selected.target = { node: { sessionKey: '', backendNodeId: 5, frameId: 'top' }, viewPoint: { x: 1, y: 1 } }
    expect(hook.selectedIsOutlined('browser-tab-1')).toBe(true)
    // The element selected before stays selected while a neighbour is outlined: its bubble is no proof.
    pick.selected.target = { node: { sessionKey: '', backendNodeId: 4, frameId: 'top' }, viewPoint: { x: 1, y: 1 } }
    expect(hook.selectedIsOutlined('browser-tab-1')).toBe(false)
    pick.highlight.record = null
    expect(hook.selectedIsOutlined('browser-tab-1')).toBe(false)
  })

  it('reports frozen only once the pause has landed, not as the freeze starts', () => {
    const { rt, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    pick.isFrozen = true
    expect(hook.state('browser-tab-1').frozen).toBe(false)
    pick.freeze.isPaused = true
    expect(hook.state('browser-tab-1').frozen).toBe(true)
  })

  it('says the page is held from the moment the selection asks for it, and while a freeze is on', () => {
    const { rt, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(hook.state('browser-tab-1').held).toBe(false)
    pick.hold.holdsPointer = true
    expect(hook.state('browser-tab-1').held).toBe(true)
    pick.hold.holdsPointer = false
    pick.freeze.isFrozen = true
    expect(hook.state('browser-tab-1').held).toBe(true)
  })

  it('reads an element\'s box from the protocol\'s DOM, with no page script', async () => {
    const { rt, pick } = runtime()
    const call = vi.fn(async (method: string): Promise<unknown> => {
      if (method === 'DOM.getDocument') return { root: { nodeId: 1 } }
      if (method === 'DOM.querySelectorAll') return { nodeIds: [7] }
      return { model: { border: [10, 20, 110, 20, 110, 50, 10, 50] } }
    })
    ;(pick as unknown as { reader: unknown }).reader = { call }
    const hook = createBrowserPickTestHook(() => rt)
    expect(await hook.elementBox('browser-tab-1', '#save')).toEqual({ x: 10, y: 20, width: 100, height: 30 })
    expect(call).toHaveBeenCalledWith('DOM.querySelectorAll', { nodeId: 1, selector: '#save' }, '')
    expect(call).toHaveBeenCalledWith('DOM.getBoxModel', { nodeId: 7 }, '')
    call.mockImplementation(async (method: string) => (method === 'DOM.getDocument' ? { root: { nodeId: 1 } } : { nodeIds: [] }))
    expect(await hook.elementBox('browser-tab-1', '#none')).toBeNull()
    // Found, but with no border quad (an element that is not rendered): no box rather than a made-up one.
    call.mockImplementation(async (method: string) => {
      if (method === 'DOM.getDocument') return { root: { nodeId: 1 } }
      if (method === 'DOM.querySelectorAll') return { nodeIds: [7] }
      return { model: {} }
    })
    expect(await hook.elementBox('browser-tab-1', '#hidden')).toBeNull()
    call.mockRejectedValue(new Error('gone'))
    expect(await hook.elementBox('browser-tab-1', '#save')).toBeNull()
  })

  it('reads the layout viewport from the protocol, with no page script', async () => {
    const { rt, pick } = runtime()
    const call = vi.fn(async (): Promise<unknown> => ({ cssLayoutViewport: { clientWidth: 785, clientHeight: 600 } }))
    ;(pick as unknown as { reader: unknown }).reader = { call }
    const hook = createBrowserPickTestHook(() => rt)
    expect(await hook.layoutView('browser-tab-1')).toEqual({ width: 785, height: 600, scale: 1, offsetX: 0, offsetY: 0 })
    expect(call).toHaveBeenCalledWith('Page.getLayoutMetrics', undefined, '')
    // A page zoomed out to fit an emulated device, panned: the visual viewport's scale and offset come with the size.
    call.mockResolvedValueOnce({ cssLayoutViewport: { clientWidth: 980, clientHeight: 2121 }, cssVisualViewport: { scale: 0.398, offsetX: 12, offsetY: 30 } })
    expect(await hook.layoutView('browser-tab-1')).toEqual({ width: 980, height: 2121, scale: 0.398, offsetX: 12, offsetY: 30 })
    call.mockResolvedValueOnce({})
    expect(await hook.layoutView('browser-tab-1')).toBeNull()
  })

  it('arms and resets the faults, the slow hint lookup on the main clock included', async () => {
    const { rt, picks } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    hook.armEmptyCaptures(1)
    hook.armCaptureFailures(1)
    hook.armWriteFailures(1)
    hook.armHints({ delayMs: 50 })
    // The wait starts with the lookup, not at the arming: the pick it is for comes later.
    expect(setTimeoutSpy).not.toHaveBeenCalledWith(expect.any(Function), 50)
    await picks.faults.hintsHook()
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 50)
    hook.armHints({ throws: true })
    await expect(picks.faults.hintsHook()).rejects.toThrow()
    expect(picks.faults.takeEmptyCapture()).toBe(true)
    hook.resetFaults()
    expect(picks.faults.takeCaptureFailure()).toBe(false)
  })

  it('025-AC-034 sets and clears the live outline’s test colours, reads the band as drawn, and gives the page as painted now', async () => {
    const { rt, picks, pick } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    const pair = { line: { r: 255, g: 0, b: 255, a: 1 }, fill: { r: 255, g: 255, b: 0, a: 1 } }
    hook.setHighlightColours(pair)
    expect(picks.faults.highlightColours()).toEqual(pair)
    hook.setHighlightColours(null)
    expect(picks.faults.highlightColours()).toBeNull()
    hook.setHighlightColours(pair)
    hook.resetFaults()
    expect(picks.faults.highlightColours()).toBeNull()
    expect(hook.band('browser-tab-1')).toBeNull()
    const state = { bounds: { x: 1, y: 2, width: 3, height: 4 }, strips: [{ tone: 'line', rect: { x: 0, y: 0, width: 3, height: 1 } }], colours: { line: '#ff00ff', fill: '#ffffff00' } }
    pick.highlight.band = state
    const read = hook.band('browser-tab-1')
    expect(read).toEqual(state)
    // A copy: the test cannot reach into the band's own record.
    expect(read).not.toBe(state)
    expect(read?.strips[0].rect).not.toBe(state.strips[0].rect)
    expect(await hook.pagePng('browser-tab-1')).toBe(Buffer.from('png bytes').toString('base64'))
    await expect(hook.pagePng('browser-tab-9')).rejects.toThrow('No browser tab browser-tab-9')
  })

  it('runs the expiry sweep on the main clock and reads and clears the bench', async () => {
    const { rt, picks, expire } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(await hook.expire('/p')).toEqual(['old.md'])
    expect(expire).toHaveBeenCalledWith('/p', new Date(Date.UTC(2026, 10, 10)))
    picks.bench.record('send', 5)
    expect(hook.bench('send')).toEqual([5])
    hook.clearBench()
    expect(hook.bench('send')).toEqual([])
  })

  it('025-AC-049 records each band draw per tab on its clock, from the latest recordBandDraws on', () => {
    const { rt, picks } = runtime()
    let now = 1_000
    const hook = createBrowserPickTestHook(() => rt, () => now)
    expect(picks.bandDrawn).toBeNull()
    hook.recordBandDraws()
    const box = { x: 1, y: 2, width: 3, height: 4 }
    picks.bandDrawn!('browser-tab-1', box, { strips: [1, 2, 3, 4, 5, 6, 7, 8] })
    now = 1_250
    picks.bandDrawn!('browser-tab-2', { x: 0, y: 0, width: 1, height: 1 }, { strips: [1] })
    picks.bandDrawn!('browser-tab-1', { x: 5, y: 6, width: 7, height: 8 }, { strips: [1, 2] })
    const draws = hook.bandDraws('browser-tab-1')
    expect(draws).toEqual([
      { atUs: 1_000, box, strips: 8 },
      { atUs: 1_250, box: { x: 5, y: 6, width: 7, height: 8 }, strips: 2 }
    ])
    // Copies: neither the band's box nor the hook's own record can be changed from outside.
    expect(draws[0].box).not.toBe(box)
    ;(draws[0].box as { x: number }).x = 99
    expect(hook.bandDraws('browser-tab-1')[0].box.x).toBe(1)
    expect(hook.bandDraws('browser-tab-2')).toHaveLength(1)
    expect(hook.bandDraws('browser-tab-9')).toEqual([])
    // A new recording forgets the earlier draws.
    hook.recordBandDraws()
    expect(hook.bandDraws('browser-tab-1')).toEqual([])
  })

  it('025-AC-049 keeps the latest BAND_DRAW_RECORDS band draws, oldest dropped first', () => {
    const { rt, picks } = runtime()
    let now = 0
    const hook = createBrowserPickTestHook(() => rt, () => now++)
    hook.recordBandDraws()
    for (let i = 0; i < BAND_DRAW_RECORDS + 1; i++) picks.bandDrawn!('browser-tab-1', { x: i, y: 0, width: 1, height: 1 }, { strips: [] })
    const draws = hook.bandDraws('browser-tab-1')
    expect(draws).toHaveLength(BAND_DRAW_RECORDS)
    expect(draws[0].box.x).toBe(1)
    expect(draws.at(-1)?.box.x).toBe(BAND_DRAW_RECORDS)
  })

  it('025-AC-049 stamps band draws on process.hrtime in µs by default', () => {
    const { rt, picks } = runtime()
    const hrtime = vi.spyOn(process.hrtime, 'bigint').mockReturnValue(123_456_789n)
    try {
      const hook = createBrowserPickTestHook(() => rt)
      hook.recordBandDraws()
      picks.bandDrawn!('browser-tab-1', { x: 0, y: 0, width: 1, height: 1 }, { strips: [] })
      expect(hook.bandDraws('browser-tab-1')[0].atUs).toBe(123_456)
    } finally {
      hrtime.mockRestore()
    }
  })

  it('plan D10 logs the page functions, Debugger.pause and Debugger.resume per tab in send order, from the latest recordSendOrder on', () => {
    const { rt, picks } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(picks.cdpSent).toBeNull()
    hook.recordSendOrder()
    const send = picks.cdpSent!
    send('browser-tab-1', 'DOM.describeNode', '')
    send('browser-tab-1', 'Runtime.callFunctionOn', '')
    send('browser-tab-2', 'Runtime.evaluate', 'S2')
    send('browser-tab-1', 'Debugger.enable', '')
    send('browser-tab-1', 'Debugger.pause', '')
    send('browser-tab-1', 'Debugger.pause', 'S1')
    send('browser-tab-1', 'Runtime.releaseObjectGroup', '')
    send('browser-tab-1', 'Debugger.resume', '')
    send('browser-tab-1', 'Runtime.evaluate', 'S1')
    const order = hook.sendOrder('browser-tab-1')
    expect(order).toEqual([
      { method: 'Runtime.callFunctionOn', sessionKey: '' },
      { method: 'Debugger.pause', sessionKey: '' },
      { method: 'Debugger.pause', sessionKey: 'S1' },
      { method: 'Debugger.resume', sessionKey: '' },
      { method: 'Runtime.evaluate', sessionKey: 'S1' }
    ])
    expect(hook.sendOrder('browser-tab-2')).toEqual([{ method: 'Runtime.evaluate', sessionKey: 'S2' }])
    expect(hook.sendOrder('browser-tab-9')).toEqual([])
    // Copies: the hook's own record cannot be changed from outside.
    ;(order[0] as { method: string }).method = 'changed'
    expect(hook.sendOrder('browser-tab-1')[0].method).toBe('Runtime.callFunctionOn')
    // A new recording forgets the earlier commands.
    hook.recordSendOrder()
    expect(hook.sendOrder('browser-tab-1')).toEqual([])
  })

  it('plan D10 keeps the latest SEND_ORDER_RECORDS commands, oldest dropped first', () => {
    const { rt, picks } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    hook.recordSendOrder()
    for (let i = 0; i < SEND_ORDER_RECORDS + 1; i++) picks.cdpSent!('browser-tab-1', 'Runtime.evaluate', String(i))
    const order = hook.sendOrder('browser-tab-1')
    expect(order).toHaveLength(SEND_ORDER_RECORDS)
    expect(order[0].sessionKey).toBe('1')
    expect(order.at(-1)?.sessionKey).toBe(String(SEND_ORDER_RECORDS))
  })

  it('throws for a missing runtime, an unknown tab and a tab without a pick pipeline', () => {
    expect(() => createBrowserPickTestHook(() => null).recordSendOrder()).toThrow('The browser runtime is not installed')
    expect(() => createBrowserPickTestHook(() => null).recordBandDraws()).toThrow('The browser runtime is not installed')
    expect(() => createBrowserPickTestHook(() => null).highlight('browser-tab-1')).toThrow('The browser runtime is not installed')
    const { rt, picks } = runtime()
    const hook = createBrowserPickTestHook(() => rt)
    expect(() => hook.state('browser-tab-9')).toThrow('No browser tab browser-tab-9')
    picks.forTab.mockReturnValueOnce(null)
    expect(() => hook.state('browser-tab-1')).toThrow('has no pick pipeline')
  })
})
