// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The device-emulation port (#499 plan § 1.3, § 1.4, § 1.6): pinned commands,
 * top-only metrics, touch on every frame target, the identity by id, the
 * start payload's order, and the facts read in the isolated world with a
 * shape check.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { createManualClock } from '../../../../shared/clock'
import { presentedIdentity } from '../site/browserUserAgent'
import { BrowserCdpSession, RESUME_DELAY_MS } from './BrowserCdpSession'
import { deviceEmulationPort, parseDeviceFacts, DEVICE_FACTS_MAX_UA_CHARS, DEVICE_SCREENSHOT_MAX_BASE64_CHARS } from './cdpDeviceEmulation'
import { DEVICE_FACTS_EVALUATE_PARAMS, deviceMetricsParams, EMIT_OFF, EMIT_ON, TOUCH_OFF, TOUCH_ON } from './cdpPinned'
import { FakeContents, flush } from './__test-helpers__/fakeCdp'

function setup() {
  const clock = createManualClock(0)
  const session = new BrowserCdpSession({ kind: 'tab', clock })
  const contents = new FakeContents()
  session.attach(contents)
  contents.debugger.clearSent()
  return { session, contents, clock, port: deviceEmulationPort(session) }
}

function attachChild(contents: FakeContents, sessionId: string, type: string): void {
  contents.debugger.emit('Target.attachedToTarget', { sessionId, targetInfo: { targetId: sessionId, type, url: 'https://x.test/' }, waitingForDebugger: true }, '')
}

const FACTS = [390, 844, 3, 'Mozilla/5.0 (iPhone)', 1, 390, 844]

beforeEach(() => vi.clearAllMocks())

describe('deviceEmulationPort', () => {
  it('sends the pinned metrics, reset, clear and safe area to the top target only', async () => {
    const { contents, port } = setup()
    await port.resetPageScale()
    await port.setMetrics('phone', 0.5)
    await port.clearMetrics()
    await port.setSafeArea()
    expect(contents.debugger.sent).toEqual([
      { method: 'Emulation.resetPageScaleFactor', params: {}, sessionId: undefined },
      { method: 'Emulation.setDeviceMetricsOverride', params: deviceMetricsParams('phone', 0.5), sessionId: undefined },
      { method: 'Emulation.clearDeviceMetricsOverride', params: {}, sessionId: undefined },
      { method: 'Emulation.setSafeAreaInsetsOverride', params: { insets: {} }, sessionId: undefined }
    ])
  })

  it('refuses a scale below the floor before anything is sent', async () => {
    const { contents, port } = setup()
    await expect(port.setMetrics('phone', 0.04)).rejects.toThrow('refused')
    expect(contents.debugger.sent).toEqual([])
  })

  it('turns touch and mouse-to-touch on and off on every frame target, never a worker; a gone child does not fail it', async () => {
    const { contents, port } = setup()
    attachChild(contents, 'F1', 'iframe')
    attachChild(contents, 'W1', 'worker')
    contents.debugger.clearSent()
    contents.debugger.reply = (c) => (c.sessionId === 'F1' ? Promise.reject(new Error('gone')) : Promise.resolve({}))
    await port.setTouch(true)
    expect(contents.debugger.sent.map((c) => [c.method, c.params, c.sessionId ?? ''])).toEqual(
      expect.arrayContaining([
        ['Emulation.setTouchEmulationEnabled', TOUCH_ON, ''],
        ['Emulation.setTouchEmulationEnabled', TOUCH_ON, 'F1'],
        ['Emulation.setEmitTouchEventsForMouse', EMIT_ON, ''],
        ['Emulation.setEmitTouchEventsForMouse', EMIT_ON, 'F1']
      ])
    )
    expect(contents.debugger.methods('W1')).toEqual([])
    contents.debugger.clearSent()
    await port.setTouch(false)
    expect(contents.debugger.sent.filter((c) => c.sessionId === undefined).map((c) => c.params)).toEqual([TOUCH_OFF, EMIT_OFF])
  })

  it('setIdentity takes an id, goes to every target by its route, and later targets get it too', async () => {
    const { session, contents, clock, port } = setup()
    attachChild(contents, 'W1', 'worker')
    contents.debugger.clearSent()
    await port.setIdentity('phone')
    expect(session.identityId).toBe('phone')
    expect(contents.debugger.sent).toEqual([
      { method: 'Emulation.setUserAgentOverride', params: presentedIdentity('phone'), sessionId: undefined },
      { method: 'Network.setUserAgentOverride', params: presentedIdentity('phone'), sessionId: 'W1' }
    ])
    attachChild(contents, 'W2', 'service_worker')
    clock.advance(RESUME_DELAY_MS)
    expect(contents.debugger.sent.find((c) => c.sessionId === 'W2')?.params).toEqual(presentedIdentity('phone'))
  })

  it('setIdentity: a child failure is logged only, a top failure rejects, and a detached session throws', async () => {
    const { session, contents, port } = setup()
    attachChild(contents, 'F1', 'iframe')
    contents.debugger.reply = (c) => (c.sessionId === 'F1' ? Promise.reject(new Error('gone')) : Promise.resolve({}))
    await expect(port.setIdentity('tablet')).resolves.toBeUndefined()
    contents.debugger.reply = () => Promise.reject(new Error('top gone'))
    await expect(port.setIdentity('desktop')).rejects.toThrow('top gone')
    session.detach()
    await expect(port.setIdentity('phone')).rejects.toThrow('not attached')
    expect(port.attached).toBe(false)
  })

  it('#499 plan § 1.3 a frame that attaches gets identity, then touch, then mouse-to-touch, then its resume', () => {
    const { contents, clock, port } = setup()
    let touch = true
    port.setStartPayload(() => ({ touch }))
    attachChild(contents, 'F1', 'iframe')
    clock.advance(RESUME_DELAY_MS)
    const methods = contents.debugger.methods('F1')
    const order = ['Emulation.setUserAgentOverride', 'Emulation.setTouchEmulationEnabled', 'Emulation.setEmitTouchEventsForMouse', 'Runtime.runIfWaitingForDebugger'].map((m) => methods.indexOf(m))
    expect(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1]!))).toBe(true)
    // A worker gets no touch; a frame while touch is suspended gets none either.
    attachChild(contents, 'W1', 'worker')
    expect(contents.debugger.methods('W1')).not.toContain('Emulation.setTouchEmulationEnabled')
    touch = false
    attachChild(contents, 'F2', 'iframe')
    expect(contents.debugger.methods('F2')).not.toContain('Emulation.setTouchEmulationEnabled')
  })

  it('reads the facts in the isolated world of the top frame, with the pinned flags and its context id', async () => {
    const { contents, port } = setup()
    contents.debugger.reply = (c) => {
      if (c.method === 'Page.getFrameTree') return Promise.resolve({ frameTree: { frame: { id: 'TOP' } } })
      if (c.method === 'Page.createIsolatedWorld') return Promise.resolve({ executionContextId: 7 })
      return Promise.resolve({ result: { value: FACTS } })
    }
    await expect(port.readFacts()).resolves.toEqual({
      screenWidth: 390,
      screenHeight: 844,
      devicePixelRatio: 3,
      userAgent: 'Mozilla/5.0 (iPhone)',
      maxTouchPoints: 1,
      innerWidth: 390,
      innerHeight: 844
    })
    expect(contents.debugger.sent[1]?.params).toEqual({ frameId: 'TOP', worldName: 'erfana-pick', grantUniveralAccess: false })
    expect(contents.debugger.sent[2]?.params).toEqual({ ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 7 })
  })

  it('SEC-3 reuses one isolated world per document, and makes a new one after the document changes', async () => {
    const { contents, port } = setup()
    let next = 7
    contents.debugger.reply = (c) => {
      if (c.method === 'Page.getFrameTree') return Promise.resolve({ frameTree: { frame: { id: 'TOP' } } })
      if (c.method === 'Page.createIsolatedWorld') return Promise.resolve({ executionContextId: next++ })
      return Promise.resolve({ result: { value: FACTS } })
    }
    const worlds = () => contents.debugger.sent.filter((s) => s.method === 'Page.createIsolatedWorld').length
    const contexts = () => contents.debugger.sent.filter((s) => s.method === 'Runtime.evaluate').map((s) => (s.params as { contextId?: number }).contextId)
    await port.readFacts()
    await port.readFacts()
    expect(worlds()).toBe(1)
    expect(contexts()).toEqual([7, 7])
    // A new document's contexts: the old world is gone.
    contents.debugger.emit('Runtime.executionContextsCleared', {}, '')
    await port.readFacts()
    expect(worlds()).toBe(2)
    expect(contexts()).toEqual([7, 7, 8])
    contents.emitDidNavigate('https://b.test/')
    await port.readFacts()
    expect(contexts()).toEqual([7, 7, 8, 9])
  })

  it('SEC-3 the facts read may name only a recorded Erfana world of the document now shown', async () => {
    const { session, contents } = setup()
    contents.debugger.reply = (c) => Promise.resolve(c.method === 'Page.createIsolatedWorld' ? { executionContextId: 7 } : {})
    // The page's own main world (any context the session did not record) is refused before anything is sent.
    expect(() => session.send('Runtime.evaluate', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 1 })).toThrow('not an Erfana isolated world')
    expect(contents.debugger.sent).toEqual([])
    await session.send('Page.createIsolatedWorld', { frameId: 'TOP', worldName: 'erfana-pick' })
    await expect(session.send('Runtime.evaluate', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 7 })).resolves.toEqual({})
    // A destroyed context, and every context after a navigation, is refused again.
    contents.debugger.emit('Runtime.executionContextDestroyed', { executionContextId: 7 }, '')
    expect(() => session.send('Runtime.evaluate', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 7 })).toThrow('not an Erfana isolated world')
    // An answer that lands after the document changed names the old document's world: not recorded.
    let answer: (value: unknown) => void = () => undefined
    contents.debugger.reply = () => new Promise((resolve) => (answer = resolve))
    const late = session.send('Page.createIsolatedWorld', { frameId: 'TOP', worldName: 'erfana-pick' })
    contents.debugger.emit('Runtime.executionContextsCleared', {}, '')
    answer({ executionContextId: 11 })
    await late
    expect(session.worlds.latestIn('TOP')).toBeNull()
    expect(() => session.send('Runtime.evaluate', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 11 })).toThrow('not an Erfana isolated world')
  })

  it('SEC-L1 reads the facts only in a world of the top frame, never one a same-site iframe pick made on the top target', async () => {
    const { session, contents, port } = setup()
    let next = 5
    contents.debugger.reply = (c) => {
      if (c.method === 'Page.getFrameTree') return Promise.resolve({ frameTree: { frame: { id: 'TOP' } } })
      if (c.method === 'Page.createIsolatedWorld') return Promise.resolve({ executionContextId: next++ })
      return Promise.resolve({ result: { value: FACTS } })
    }
    // The pick's world in a same-site iframe: same top target, the child frame's id.
    await session.send('Page.createIsolatedWorld', { frameId: 'CHILD', worldName: 'erfana-pick', grantUniveralAccess: false })
    contents.debugger.clearSent()
    await port.readFacts()
    expect(contents.debugger.sent.map((s) => [s.method, s.params])).toEqual([
      ['Page.getFrameTree', {}],
      ['Page.createIsolatedWorld', { frameId: 'TOP', worldName: 'erfana-pick', grantUniveralAccess: false }],
      ['Runtime.evaluate', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 6 }]
    ])
  })

  it('answers null for a frame tree or world it cannot use', async () => {
    const { contents, port } = setup()
    contents.debugger.reply = () => Promise.resolve({})
    await expect(port.readFacts()).resolves.toBeNull()
    contents.debugger.reply = (c) => Promise.resolve(c.method === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'TOP' } } } : { executionContextId: 1.5 })
    await expect(port.readFacts()).resolves.toBeNull()
  })

  it.each([
    ['other', false],
    ['target closed', true]
  ])('passes the detach on: for "%s" the page is closing is %s', async (reason, targetClosed) => {
    const { contents, port } = setup()
    const seen = vi.fn()
    port.onDetached(seen)
    contents.debugger.emitDetach(reason)
    await flush()
    expect(seen).toHaveBeenCalledExactlyOnceWith(targetClosed)
  })

  it('passes the probe state through', () => {
    expect(typeof setup().port.probe.isRunning).toBe('boolean')
  })
})

describe('parseDeviceFacts', () => {
  it('takes exactly 7 values: finite numbers and a short user agent', () => {
    expect(parseDeviceFacts(FACTS)).not.toBeNull()
    expect(parseDeviceFacts(FACTS.slice(0, 6))).toBeNull()
    expect(parseDeviceFacts([...FACTS, 1])).toBeNull()
    expect(parseDeviceFacts([Number.NaN, ...FACTS.slice(1)])).toBeNull()
    expect(parseDeviceFacts([390, 844, 3, 5, 1, 390, 844])).toBeNull()
    expect(parseDeviceFacts([390, 844, 3, 'x'.repeat(DEVICE_FACTS_MAX_UA_CHARS + 1), 1, 390, 844])).toBeNull()
    expect(parseDeviceFacts('390')).toBeNull()
  })
})

describe('BrowserCdpSession.detachForTest', () => {
  it('detaches the debugger in a test build, so the real detached path runs; throws in a production build', () => {
    const { session, contents } = setup()
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', false)
    expect(() => session.detachForTest()).toThrow('e2e builds only')
    vi.stubGlobal('__ERFANA_TEST_HOOKS__', true)
    session.detachForTest()
    expect(contents.debugger.attached).toBe(false)
    vi.unstubAllGlobals()
  })

  it('#499 takes the device-size screenshot on the top target with the pinned params, and refuses a malformed answer', async () => {
    const { contents, port } = setup()
    contents.debugger.reply = () => Promise.resolve({ data: Buffer.from([137, 80, 78, 71]).toString('base64') })
    await expect(port.captureScreenshot()).resolves.toEqual(new Uint8Array([137, 80, 78, 71]))
    expect(contents.debugger.sent).toEqual([{ method: 'Page.captureScreenshot', params: { format: 'png' }, sessionId: undefined }])
    for (const answer of [{}, { data: '' }, { data: 7 }, null, { data: 'A'.repeat(DEVICE_SCREENSHOT_MAX_BASE64_CHARS + 1) }]) {
      contents.debugger.reply = () => Promise.resolve(answer)
      await expect(port.captureScreenshot()).resolves.toBeNull()
    }
  })
})
