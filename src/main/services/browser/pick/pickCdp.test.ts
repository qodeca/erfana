// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../shared/clock'
import { ISOLATED_WORLD_NAME, PICK_OBJECT_GROUP } from '../cdp/cdpPinned'
import { PICK_CHAIN, REACT_DEBUG_STACK } from '../cdp/cdpPickFunctions'
import { numberField, PAGE_FUNCTION_METHODS, PickReader, PickReadError, sameNode, stringField } from './pickCdp'
import { FakePickCdp, frameTarget } from './__test-helpers__/fakePickCdp'

const NODE = { sessionKey: '', backendNodeId: 7, frameId: 'top' }

describe('PickReader', () => {
  it('turns a synchronous refusal of the session into a rejection', async () => {
    const cdp = new FakePickCdp()
    cdp.send = () => {
      throw new Error('not allowed')
    }
    await expect(new PickReader(cdp).call('DOM.enable', {}, '')).rejects.toThrow('not allowed')
  })

  it('tells onSent of each command the session took, in send order; not of a refused or gated one (plan D10)', async () => {
    const cdp = new FakePickCdp().handle('Runtime.callFunctionOn', () => ({ result: { value: 1 } }))
    const reader = new PickReader(cdp)
    // Unset: nothing to tell, the call still goes.
    await reader.call('DOM.describeNode', {}, '')
    const told: string[] = []
    reader.onSent = (method, sessionKey) => void told.push(`${sessionKey}:${method}`)
    await reader.call('Runtime.callFunctionOn', {}, 'S1')
    await reader.call('Debugger.pause', undefined, '')
    reader.gate.close()
    await expect(reader.call('Runtime.evaluate', {}, '')).rejects.toThrow('gated')
    reader.gate.open()
    await reader.call('Debugger.resume', undefined, '')
    const send = cdp.send.bind(cdp)
    cdp.send = (method, params, sessionKey) => {
      if (method === 'DOM.enable') throw new Error('not allowed')
      return send(method, params, sessionKey)
    }
    await expect(reader.call('DOM.enable', {}, '')).rejects.toThrow('not allowed')
    expect(told).toEqual(['S1:Runtime.callFunctionOn', ':Debugger.pause', ':Debugger.resume'])
  })

  it("resolves a node in Erfana's isolated world, created once per frame with the pinned name and no universal access", async () => {
    const cdp = new FakePickCdp()
      .handle('Page.createIsolatedWorld', () => ({ executionContextId: 4 }))
      .handle('DOM.resolveNode', () => ({ object: { objectId: 'o1' } }))
    const reader = new PickReader(cdp)
    expect(await reader.resolve(NODE, 'isolated')).toBe('o1')
    expect(await reader.resolve(NODE, 'isolated')).toBe('o1')
    expect(cdp.calls('Page.createIsolatedWorld')).toEqual([
      { method: 'Page.createIsolatedWorld', params: { frameId: 'top', worldName: ISOLATED_WORLD_NAME, grantUniveralAccess: false }, sessionKey: '' }
    ])
    expect(cdp.calls('DOM.resolveNode')[0].params).toEqual({ backendNodeId: 7, objectGroup: PICK_OBJECT_GROUP, executionContextId: 4 })
  })

  it('makes a fresh world once when the cached one is stale (a new document), and forgets worlds on reset and per session', async () => {
    let context = 1
    let stale = true
    const cdp = new FakePickCdp()
      .handle('Page.createIsolatedWorld', () => ({ executionContextId: context++ }))
      .handle('DOM.resolveNode', (p) => {
        if (p.executionContextId === 1 && stale) throw new Error('Cannot find context')
        return { object: { objectId: `o${String(p.executionContextId)}` } }
      })
    const reader = new PickReader(cdp)
    expect(await reader.resolve(NODE, 'isolated')).toBe('o2')
    stale = false
    reader.reset()
    expect(await reader.resolve(NODE, 'isolated')).toBe('o3')
    reader.forgetSession('')
    expect(await reader.resolve(NODE, 'isolated')).toBe('o4')
    reader.forgetSession('other')
    expect(await reader.resolve(NODE, 'isolated')).toBe('o4')
  })

  it('drops a world that could not be created, so the next ask tries again', async () => {
    let fail = true
    const cdp = new FakePickCdp()
      .handle('Page.createIsolatedWorld', () => (fail ? {} : { executionContextId: 9 }))
      .handle('DOM.resolveNode', () => ({ object: { objectId: 'o9' } }))
    const reader = new PickReader(cdp)
    await expect(reader.resolve(NODE, 'isolated')).rejects.toBeInstanceOf(PickReadError)
    fail = false
    expect(await reader.resolve(NODE, 'isolated')).toBe('o9')
  })

  it("resolves in the page's main world without an isolated world (the React lookup)", async () => {
    const cdp = new FakePickCdp().handle('DOM.resolveNode', () => ({ object: { objectId: 'm1' } }))
    expect(await new PickReader(cdp).resolve(NODE, 'main')).toBe('m1')
    expect(cdp.calls('Page.createIsolatedWorld')).toEqual([])
    const none = new FakePickCdp().handle('DOM.resolveNode', () => ({ object: {} }))
    await expect(new PickReader(none).resolve(NODE, 'main')).rejects.toBeInstanceOf(PickReadError)
  })

  it('calls a pinned function with its exact source, side effects refused, by value, in the pick group', async () => {
    const cdp = new FakePickCdp().handle('Runtime.callFunctionOn', () => ({ result: { value: 42 } }))
    expect(await new PickReader(cdp).callValue('', 'o1', PICK_CHAIN, [3])).toBe(42)
    expect(cdp.calls('Runtime.callFunctionOn')[0].params).toEqual({
      functionDeclaration: PICK_CHAIN.source,
      objectId: 'o1',
      throwOnSideEffect: true,
      returnByValue: true,
      silent: true,
      objectGroup: PICK_OBJECT_GROUP,
      userGesture: false,
      awaitPromise: false,
      arguments: [{ value: 3 }]
    })
  })

  it('fails a call that threw in the page or answered nothing usable', async () => {
    const threw = new FakePickCdp().handle('Runtime.callFunctionOn', () => ({ result: {}, exceptionDetails: { text: 'EvalError' } }))
    await expect(new PickReader(threw).callValue('', 'o', PICK_CHAIN)).rejects.toThrow('Pick read failed: pickChain')
    const junk = new FakePickCdp().handle('Runtime.callFunctionOn', () => 'junk')
    await expect(new PickReader(junk).callObject('', 'o', PICK_CHAIN)).rejects.toBeInstanceOf(PickReadError)
  })

  it('answers the returned handle, or null for a null result', async () => {
    let answer: unknown = { result: { objectId: 'o5' } }
    const cdp = new FakePickCdp().handle('Runtime.callFunctionOn', () => answer)
    const reader = new PickReader(cdp)
    expect(await reader.callObject('', 'o', PICK_CHAIN)).toBe('o5')
    expect(cdp.calls('Runtime.callFunctionOn')[0].params).toMatchObject({ returnByValue: false })
    answer = { result: { subtype: 'null' } }
    expect(await reader.callObject('', 'o', PICK_CHAIN)).toBeNull()
  })

  it("answers a returned error's description by handle, or null for anything else (the React 19 stack read)", async () => {
    let answer: unknown = { result: { type: 'object', subtype: 'error', objectId: 'o6', description: 'Error: react-stack-top-frame\n    at x' } }
    const cdp = new FakePickCdp().handle('Runtime.callFunctionOn', () => answer)
    const reader = new PickReader(cdp)
    expect(await reader.callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: react-stack-top-frame\n    at x')
    expect(cdp.calls('Runtime.callFunctionOn')[0]).toMatchObject({
      sessionKey: 'S1',
      params: { functionDeclaration: REACT_DEBUG_STACK.source, returnByValue: false, throwOnSideEffect: true, objectGroup: PICK_OBJECT_GROUP }
    })
    answer = { result: { type: 'object', subtype: 'null', value: null } }
    expect(await reader.callErrorDescription('', 'o', REACT_DEBUG_STACK)).toBeNull()
    answer = { result: { type: 'object', className: 'Object', description: 'Object' } }
    expect(await reader.callErrorDescription('', 'o', REACT_DEBUG_STACK)).toBeNull()
    answer = { result: { type: 'object', subtype: 'error' } }
    expect(await reader.callErrorDescription('', 'o', REACT_DEBUG_STACK)).toBeNull()
  })

  it('46-10: reads the stack from the handle\'s own stored `stack` string when the description has only the message', async () => {
    const stored = 'Error: react-stack-top-frame\n    at exports.jsxDEV (http://x/app.js:1:2)\n    at ItemRow (http://x/app.js:3:4)'
    let props: unknown = { result: [{ name: 'message', value: { type: 'string', value: 'react-stack-top-frame' } }, { name: 'stack', value: { type: 'string', value: stored } }] }
    const cdp = new FakePickCdp()
      .handle('Runtime.callFunctionOn', () => ({ result: { type: 'object', subtype: 'error', objectId: 'e1', description: 'Error: react-stack-top-frame' } }))
      .handle('Runtime.getProperties', () => props)
    const reader = new PickReader(cdp)
    expect(await reader.callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe(stored)
    expect(cdp.calls('Runtime.getProperties')[0]).toMatchObject({
      sessionKey: 'S1',
      params: { objectId: 'e1', ownProperties: true, accessorPropertiesOnly: false, generatePreview: false, nonIndexedPropertiesOnly: true }
    })
    // A page that made `stack` an accessor: listed with its getter, never called – no text from it, the description stays.
    props = { result: [{ name: 'stack', get: { type: 'function', objectId: 'g1' } }] }
    expect(await reader.callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: react-stack-top-frame')
    props = { result: [{ name: 'stack', value: { type: 'number', value: 3 } }] }
    expect(await reader.callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: react-stack-top-frame')
    props = 'junk'
    expect(await reader.callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: react-stack-top-frame')
    // A refused or failed read keeps the description too.
    const failing = new FakePickCdp()
      .handle('Runtime.callFunctionOn', () => ({ result: { type: 'object', subtype: 'error', objectId: 'e2', description: 'Error: m' } }))
      .handle('Runtime.getProperties', () => {
        throw new Error('refused')
      })
    expect(await new PickReader(failing).callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: m')
    // A handle without an id: nothing more to ask.
    const noId = new FakePickCdp().handle('Runtime.callFunctionOn', () => ({ result: { type: 'object', subtype: 'error', description: 'Error: n' } }))
    expect(await new PickReader(noId).callErrorDescription('S1', 'o', REACT_DEBUG_STACK)).toBe('Error: n')
    expect(noId.calls('Runtime.getProperties')).toEqual([])
  })

  it('runs a function on a node in the isolated world', async () => {
    const cdp = new FakePickCdp()
      .handle('Page.createIsolatedWorld', () => ({ executionContextId: 1 }))
      .handle('DOM.resolveNode', () => ({ object: { objectId: 'o1' } }))
      .handle('Runtime.callFunctionOn', (p) => ({ result: { value: p.objectId } }))
    expect(await new PickReader(cdp).valueOn(NODE, PICK_CHAIN)).toBe('o1')
  })

  it('releases the pick group in every attached target, never rejecting', async () => {
    const cdp = new FakePickCdp().handle('Runtime.releaseObjectGroup', (_p, key) => {
      if (key === 'S1') throw new Error('gone')
      return {}
    })
    cdp.targets.push(frameTarget('S1', 'F1'))
    await expect(new PickReader(cdp).releaseAll()).resolves.toBeUndefined()
    expect(cdp.calls('Runtime.releaseObjectGroup').map((c) => [c.sessionKey, c.params])).toEqual([
      ['', { objectGroup: PICK_OBJECT_GROUP }],
      ['S1', { objectGroup: PICK_OBJECT_GROUP }]
    ])
  })
})

describe('CDP answer fields', () => {
  it('reads finite numbers and strings, with fallbacks', () => {
    expect(numberField({ a: 3 }, 'a')).toBe(3)
    expect(numberField({ a: Number.POSITIVE_INFINITY }, 'a', 9)).toBe(9)
    expect(numberField(null, 'a')).toBe(0)
    expect(stringField({ a: 'x' }, 'a')).toBe('x')
    expect(stringField({ a: 1 }, 'a')).toBe('')
  })
})

describe('PageCallGate (plan D10)', () => {
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }

  it('a closed gate refuses every Runtime page function without sending; calls in flight are counted', async () => {
    const cdp = new FakePickCdp()
    let answer: (value: unknown) => void = () => undefined
    cdp.handle('Runtime.callFunctionOn', () => new Promise((resolve) => (answer = resolve)))
    const reader = new PickReader(cdp)
    const inFlight = reader.call('Runtime.callFunctionOn', { objectId: 'o1' }, '')
    expect(reader.gate.pending).toBe(1)
    reader.gate.close()
    const sentBefore = cdp.sent.length
    for (const method of PAGE_FUNCTION_METHODS) {
      const refused = reader.call(method, {}, '')
      await expect(refused).rejects.toBeInstanceOf(PickReadError)
      await expect(refused).rejects.toMatchObject({ fn: 'gated' })
    }
    expect(cdp.sent.length).toBe(sentBefore)
    // Other commands still go: the freeze itself, the DOM reads.
    await reader.call('Debugger.pause', undefined, '')
    await reader.call('DOM.describeNode', { backendNodeId: 1 }, '')
    expect(cdp.sent.slice(sentBefore).map((c) => c.method)).toEqual(['Debugger.pause', 'DOM.describeNode'])
    expect(reader.gate.pending).toBe(1)
    answer({ result: { value: 1 } })
    await inFlight
    await flush()
    expect(reader.gate.pending).toBe(0)
    reader.gate.open()
    void reader.call('Runtime.callFunctionOn', {}, '')
    expect(cdp.calls('Runtime.callFunctionOn')).toHaveLength(2)
    expect(reader.gate.pending).toBe(1)
  })

  it('counts a refused or failed page function out again', async () => {
    const cdp = new FakePickCdp().handle('Runtime.callFunctionOn', () => Promise.reject(new Error('gone')))
    const reader = new PickReader(cdp)
    await expect(reader.call('Runtime.callFunctionOn', {}, '')).rejects.toThrow('gone')
    await flush()
    expect(reader.gate.pending).toBe(0)
  })

  it('drained: true at once with nothing in flight, true when the last call answers in time, false at the limit', async () => {
    const clock = createManualClock(0)
    const cdp = new FakePickCdp()
    const answers: Array<(value: unknown) => void> = []
    cdp.handle('Runtime.callFunctionOn', () => new Promise((resolve) => answers.push(resolve)))
    const reader = new PickReader(cdp)
    await expect(reader.gate.drained(250, clock)).resolves.toBe(true)

    void reader.call('Runtime.callFunctionOn', {}, '')
    await flush()
    const inTime = reader.gate.drained(250, clock)
    clock.advance(249)
    answers.shift()?.({})
    await expect(inTime).resolves.toBe(true)

    void reader.call('Runtime.callFunctionOn', {}, '')
    await flush()
    const stuck = reader.gate.drained(250, clock)
    clock.advance(250)
    await expect(stuck).resolves.toBe(false)
    expect(reader.gate.pending).toBe(1)
  })
})

describe('sameNode', () => {
  it('compares the session and the backend id, not the frame', () => {
    expect(sameNode(NODE, { ...NODE, frameId: 'other' })).toBe(true)
    expect(sameNode(NODE, { ...NODE, backendNodeId: 8 })).toBe(false)
    expect(sameNode(NODE, { ...NODE, sessionKey: 's2' })).toBe(false)
  })
})
