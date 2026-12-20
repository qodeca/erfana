// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { allowedMethods, CdpRefusedError, checkCdpCommand, jsonEqual, type CdpCheckContext } from './cdpAllowList'
import { PICK_ANCHOR_FACTS, PICK_FOCUSED, PICK_SELECTION, PICK_SIBLING } from './cdpPickFunctions'
import {
  CDP_PAGE_FUNCTIONS,
  DEVICE_FACTS_EVALUATE_PARAMS,
  DEVICE_METRICS_BASE,
  DEVICE_SCREENSHOT_PARAMS,
  EMIT_OFF,
  EMIT_ON,
  ISOLATED_WORLD_NAME,
  MIN_FIT_SCALE,
  OUTER_HTML_CUT,
  SAFE_AREA_PARAMS,
  TOUCH_OFF,
  TOUCH_ON,
  deviceFactsEvaluateParams,
  deviceMetricsParams,
  pickOutlineParams
} from './cdpPinned'
import { TOP_TARGET } from './cdpTypes'
import { currentBrowserUserAgentOverride, presentedIdentity } from '../site/browserUserAgent'

function refusal(fn: () => unknown): CdpRefusedError {
  try {
    fn()
  } catch (error) {
    if (error instanceof CdpRefusedError) return error
    throw error
  }
  throw new Error('expected a refusal')
}

describe('cdpAllowList – the pinned method lists (§ 5, 025-NFR-001)', () => {
  it('pins the tab-kind list exactly', () => {
    expect(allowedMethods('tab')).toEqual([
      'CSS.disable',
      'CSS.enable',
      'CSS.getComputedStyleForNode',
      'CSS.getMatchedStylesForNode',
      'DOM.describeNode',
      'DOM.disable',
      'DOM.enable',
      'DOM.getBoxModel',
      'DOM.getContentQuads',
      'DOM.getDocument',
      'DOM.getFrameOwner',
      'DOM.getNodeForLocation',
      'DOM.querySelectorAll',
      'DOM.resolveNode',
      'Debugger.disable',
      'Debugger.enable',
      'Debugger.pause',
      'Debugger.resume',
      'Emulation.clearDeviceMetricsOverride',
      'Emulation.resetPageScaleFactor',
      'Emulation.setDeviceMetricsOverride',
      'Emulation.setEmitTouchEventsForMouse',
      'Emulation.setFocusEmulationEnabled',
      'Emulation.setSafeAreaInsetsOverride',
      'Emulation.setTouchEmulationEnabled',
      'Emulation.setUserAgentOverride',
      'Log.disable',
      'Log.enable',
      'Network.disable',
      'Network.enable',
      'Network.setUserAgentOverride',
      'Overlay.clearPersistentOutlines',
      'Overlay.disable',
      'Overlay.enable',
      'Overlay.hideHighlight',
      'Overlay.highlightQuad',
      'Overlay.setPersistentOutline',
      'Overlay.setPersistentOutlinesHidden',
      'Page.captureScreenshot',
      'Page.createIsolatedWorld',
      'Page.enable',
      'Page.getFrameTree',
      'Page.getLayoutMetrics',
      'Page.handleJavaScriptDialog',
      'Runtime.callFunctionOn',
      'Runtime.disable',
      'Runtime.discardConsoleEntries',
      'Runtime.enable',
      'Runtime.evaluate',
      'Runtime.getProperties',
      'Runtime.releaseObjectGroup',
      'Runtime.runIfWaitingForDebugger',
      'Target.setAutoAttach'
    ])
  })

  it('46-10: Runtime.getProperties only lists own properties, without previews or accessor-only listing, and not on a popup', () => {
    const ok = { objectId: 'o1', ownProperties: true, accessorPropertiesOnly: false, generatePreview: false, nonIndexedPropertiesOnly: true }
    expect(() => checkCdpCommand('tab', 'Runtime.getProperties', ok)).not.toThrow()
    expect(() => checkCdpCommand('tab', 'Runtime.getProperties', { objectId: 'o1', ownProperties: true })).not.toThrow()
    for (const bad of [
      { objectId: 'o1' },
      { objectId: '', ownProperties: true },
      { objectId: 'o1', ownProperties: false },
      { objectId: 'o1', ownProperties: true, generatePreview: true },
      { objectId: 'o1', ownProperties: true, accessorPropertiesOnly: true },
      { objectId: 'o1', ownProperties: true, nonIndexedPropertiesOnly: false },
      { objectId: 'o1', ownProperties: true, extra: 1 }
    ]) {
      expect(() => checkCdpCommand('tab', 'Runtime.getProperties', bad), JSON.stringify(bad)).toThrow(CdpRefusedError)
    }
    expect(refusal(() => checkCdpCommand('popup', 'Runtime.getProperties', ok)).rule).toBe('not allowed for the popup kind')
  })

  it('pins the popup-kind list exactly: no pick, overlay, freeze or page function', () => {
    expect(allowedMethods('popup')).toEqual([
      'Emulation.setUserAgentOverride',
      'Log.disable',
      'Log.enable',
      'Network.disable',
      'Network.enable',
      'Network.setUserAgentOverride',
      'Page.enable',
      'Page.handleJavaScriptDialog',
      'Runtime.disable',
      'Runtime.discardConsoleEntries',
      'Runtime.enable',
      'Runtime.evaluate',
      'Runtime.releaseObjectGroup',
      'Runtime.runIfWaitingForDebugger',
      'Target.setAutoAttach'
    ])
  })

  it.each([
    'Runtime.compileScript',
    'Runtime.addBinding',
    'Page.navigate',
    'Page.addScriptToEvaluateOnNewDocument',
    'Input.dispatchKeyEvent',
    'Network.getResponseBody',
    'Storage.getCookies',
    'Target.createTarget',
    'Overlay.setInspectMode',
    'Overlay.highlightNode',
    'Overlay.getPersistentOutlinesForTest',
    'Browser.close',
    'runtime.enable',
    ''
  ])('refuses %s, which no list holds', method => {
    expect(refusal(() => checkCdpCommand('tab', method)).rule).toBe('not allowed for the tab kind')
  })

  it.each([
    'DOM.enable',
    'Overlay.highlightQuad',
    'Runtime.callFunctionOn',
    'Debugger.pause',
    'Page.createIsolatedWorld',
    'Overlay.setPersistentOutline',
    'Overlay.clearPersistentOutlines',
    'Overlay.setPersistentOutlinesHidden'
  ])(
    'refuses %s on the popup kind',
    method => {
      expect(refusal(() => checkCdpCommand('popup', method, {})).rule).toBe('not allowed for the popup kind')
    }
  )
})

describe('cdpAllowList – parameter pinning (S23)', () => {
  it('accepts only the fixed auto-attach options', () => {
    expect(checkCdpCommand('tab', 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })).toEqual({
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true
    })
    for (const params of [
      { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
      { autoAttach: true, waitForDebuggerOnStart: true, flatten: false },
      { autoAttach: true, waitForDebuggerOnStart: true },
      { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'browser' }] }
    ]) {
      expect(refusal(() => checkCdpCommand('tab', 'Target.setAutoAttach', params)).rule).toBe('pinned parameters')
    }
  })

  it("accepts Runtime.evaluate only as the hang probe with expression '0'", () => {
    expect(checkCdpCommand('tab', 'Runtime.evaluate', { expression: '0', returnByValue: true, silent: true })).toBeTruthy()
    for (const params of [
      { expression: '1', returnByValue: true, silent: true },
      { expression: 'document.cookie', returnByValue: true, silent: true },
      { expression: '0', returnByValue: true, silent: true, userGesture: true },
      { expression: '0', returnByValue: true, silent: true, includeCommandLineAPI: true },
      { expression: '0' },
      undefined
    ]) {
      expect(refusal(() => checkCdpCommand('popup', 'Runtime.evaluate', params)).rule).toBe('pinned parameters')
    }
  })

  describe('Runtime.callFunctionOn', () => {
    const ok = { functionDeclaration: OUTER_HTML_CUT.source, objectId: 'obj-1', throwOnSideEffect: true }

    it('accepts a registered function with its pinned side-effect flag', () => {
      expect(checkCdpCommand('tab', 'Runtime.callFunctionOn', ok)).toEqual(ok)
      expect(
        checkCdpCommand('tab', 'Runtime.callFunctionOn', {
          ...ok,
          userGesture: false,
          awaitPromise: false,
          returnByValue: true,
          silent: true,
          objectGroup: 'erfana-pick',
          arguments: [{ value: 1 }, { value: 'a' }, { value: null }, { value: true }]
        })
      ).toBeTruthy()
    })

    it('accepts the keyboard start read (PICK_FOCUSED, plan D29) with the predicates unchanged, on a tab only', () => {
      const focused = { functionDeclaration: PICK_FOCUSED.source, objectId: 'obj-doc', throwOnSideEffect: true, returnByValue: false, silent: true, objectGroup: 'erfana-pick', userGesture: false, awaitPromise: false }
      expect(checkCdpCommand('tab', 'Runtime.callFunctionOn', focused)).toEqual(focused)
      expect(refusal(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', { ...focused, throwOnSideEffect: false })).rule).toBe('parameter throwOnSideEffect')
      expect(() => checkCdpCommand('popup', 'Runtime.callFunctionOn', focused)).toThrow(CdpRefusedError)
      // The reads around it go through the rules that were already there.
      expect(checkCdpCommand('tab', 'DOM.getDocument', { depth: 0 })).toEqual({ depth: 0 })
      expect(checkCdpCommand('tab', 'DOM.describeNode', { objectId: 'obj-focused' })).toEqual({ objectId: 'obj-focused' })
    })

    it('accepts the sibling and anchor-facts reads (#530) pinned read-only, on a tab only', () => {
      for (const fn of [PICK_SIBLING, PICK_ANCHOR_FACTS]) {
        const call = { functionDeclaration: fn.source, objectId: 'obj-1', throwOnSideEffect: true, returnByValue: false, silent: true, objectGroup: 'erfana-pick', userGesture: false, awaitPromise: false }
        expect(checkCdpCommand('tab', 'Runtime.callFunctionOn', call)).toEqual(call)
        expect(refusal(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', { ...call, throwOnSideEffect: false })).rule).toBe('parameter throwOnSideEffect')
        expect(() => checkCdpCommand('popup', 'Runtime.callFunctionOn', call)).toThrow(CdpRefusedError)
        // A changed source is no pinned function.
        expect(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', { ...call, functionDeclaration: `${fn.source} ` })).toThrow(CdpRefusedError)
      }
    })

    it('refuses the selection read (#530): it is not pinned, it runs in the isolated world instead', () => {
      const call = { functionDeclaration: PICK_SELECTION.source, objectId: 'obj-1', throwOnSideEffect: true, returnByValue: true, silent: true, objectGroup: 'erfana-pick', userGesture: false, awaitPromise: false }
      expect(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', call)).toThrow(CdpRefusedError)
    })

    it('every registered function is frozen and carries a side-effect flag', () => {
      expect(Object.isFrozen(CDP_PAGE_FUNCTIONS)).toBe(true)
      for (const fn of CDP_PAGE_FUNCTIONS) {
        expect(Object.isFrozen(fn)).toBe(true)
        expect(typeof fn.throwOnSideEffect).toBe('boolean')
      }
    })

    it.each([
      ['an unregistered function', { ...ok, functionDeclaration: 'function () { return document.cookie }' }, 'function not in the registry'],
      ['a registered function with a trailing space', { ...ok, functionDeclaration: `${OUTER_HTML_CUT.source} ` }, 'function not in the registry'],
      ['userGesture true', { ...ok, userGesture: true }, 'parameter userGesture'],
      ['awaitPromise true', { ...ok, awaitPromise: true }, 'parameter awaitPromise'],
      ['throwOnSideEffect false', { ...ok, throwOnSideEffect: false }, 'parameter throwOnSideEffect'],
      ['throwOnSideEffect absent', { functionDeclaration: OUTER_HTML_CUT.source, objectId: 'obj-1' }, 'parameter throwOnSideEffect'],
      ['an execution context instead of an object', { ...ok, executionContextId: 3 }, 'unexpected parameter executionContextId'],
      ['an object argument', { ...ok, arguments: [{ objectId: 'x' }] }, 'parameter arguments'],
      ['too many arguments', { ...ok, arguments: Array.from({ length: 5 }, () => ({ value: 1 })) }, 'parameter arguments'],
      ['a foreign object group', { ...ok, objectGroup: 'page' }, 'parameter objectGroup'],
      ['generatePreview', { ...ok, generatePreview: true }, 'unexpected parameter generatePreview']
    ])('refuses %s', (_name, params, rule) => {
      expect(refusal(() => checkCdpCommand('tab', 'Runtime.callFunctionOn', params)).rule).toBe(rule)
    })
  })

  it('refuses DOM.getDocument with depth -1 or deeper than 1, and pierce', () => {
    expect(checkCdpCommand('tab', 'DOM.getDocument', { depth: 1 })).toEqual({ depth: 1 })
    expect(checkCdpCommand('tab', 'DOM.getDocument', { depth: 0 })).toEqual({ depth: 0 })
    expect(checkCdpCommand('tab', 'DOM.getDocument')).toEqual({})
    for (const params of [{ depth: -1 }, { depth: 2 }, { depth: 1, pierce: true }]) {
      expect(() => checkCdpCommand('tab', 'DOM.getDocument', params)).toThrow(CdpRefusedError)
    }
  })

  it('takes the click rule and the topmost rule of the hit test, and requires the caller to name one (ADR 0007 decision 4, amended 2026-11-05)', () => {
    expect(checkCdpCommand('tab', 'DOM.getNodeForLocation', { x: 1, y: 2, ignorePointerEventsNone: false })).toBeTruthy()
    expect(checkCdpCommand('tab', 'DOM.getNodeForLocation', { x: 1, y: 2, ignorePointerEventsNone: true })).toEqual({ x: 1, y: 2, ignorePointerEventsNone: true })
    expect(() => checkCdpCommand('tab', 'DOM.getNodeForLocation', { x: 1, y: 2 })).toThrow(CdpRefusedError)
    expect(() => checkCdpCommand('tab', 'DOM.getNodeForLocation', { x: 1, y: 2, ignorePointerEventsNone: 'yes' })).toThrow(CdpRefusedError)
    expect(() => checkCdpCommand('tab', 'DOM.getNodeForLocation', { x: 1.5, y: 2, ignorePointerEventsNone: false })).toThrow(CdpRefusedError)
    expect(() => checkCdpCommand('popup', 'DOM.getNodeForLocation', { x: 1, y: 2, ignorePointerEventsNone: true })).toThrow(CdpRefusedError)
  })

  it('pins the isolated world name and refuses universal access', () => {
    expect(checkCdpCommand('tab', 'Page.createIsolatedWorld', { frameId: 'F', worldName: ISOLATED_WORLD_NAME })).toBeTruthy()
    expect(() => checkCdpCommand('tab', 'Page.createIsolatedWorld', { frameId: 'F', worldName: 'other' })).toThrow(CdpRefusedError)
    expect(() =>
      checkCdpCommand('tab', 'Page.createIsolatedWorld', { frameId: 'F', worldName: ISOLATED_WORLD_NAME, grantUniveralAccess: true })
    ).toThrow(CdpRefusedError)
  })

  it('accepts only the outline-only highlight: no fill, one quad, an RGBA outline (Q2)', () => {
    const square = [10, 10, 110, 10, 110, 40, 10, 40]
    expect(checkCdpCommand('tab', 'Overlay.highlightQuad', pickOutlineParams(square))).toBeTruthy()
    // #507: the fallback's outline is now the violet-active line; the unchanged predicates still accept it, with no fill.
    expect(pickOutlineParams(square).outlineColor).toEqual({ r: 118, g: 128, b: 255, a: 1 })
    expect(pickOutlineParams(square).color).toEqual({ r: 0, g: 0, b: 0, a: 0 })
    // The Select fill is not allowed through the engine: a translucent violet `color` is refused.
    expect(() => checkCdpCommand('tab', 'Overlay.highlightQuad', { ...pickOutlineParams(square), color: { r: 160, g: 168, b: 255, a: 0.2 } })).toThrow(CdpRefusedError)
    const forced = pickOutlineParams(square, { r: 0, g: 120, b: 215, a: 1 })
    expect(checkCdpCommand('tab', 'Overlay.highlightQuad', forced)).toBeTruthy()
    const outline = pickOutlineParams(square)
    for (const params of [
      { ...outline, color: { r: 160, g: 168, b: 255, a: 0.25 } },
      { ...outline, color: undefined },
      { ...outline, quad: [1, 2, 3] },
      { ...outline, quad: [...square.slice(0, 7), Number.NaN] },
      { ...outline, outlineColor: 'red' },
      { ...outline, outlineColor: { r: 0, g: 0, b: 0, a: 2 } },
      { ...outline, showInfo: true }
    ]) {
      expect(() => checkCdpCommand('tab', 'Overlay.highlightQuad', params)).toThrow(CdpRefusedError)
    }
  })

  it('pins zero network buffers', () => {
    expect(checkCdpCommand('tab', 'Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 })).toBeTruthy()
    expect(() => checkCdpCommand('tab', 'Network.enable', {})).toThrow(CdpRefusedError)
    expect(() =>
      checkCdpCommand('tab', 'Network.enable', { maxTotalBufferSize: 1, maxResourceBufferSize: 0, maxPostDataSize: 0 })
    ).toThrow(CdpRefusedError)
  })

  it.each([
    ['tab', 'Emulation.setUserAgentOverride'],
    ['tab', 'Network.setUserAgentOverride'],
    ['popup', 'Emulation.setUserAgentOverride'],
    ['popup', 'Network.setUserAgentOverride']
  ] as const)('025-FR-024 pins %s %s to the browser identity and nothing else', (kind, method) => {
    const identity = currentBrowserUserAgentOverride()
    expect(checkCdpCommand(kind, method, identity)).toEqual(identity)
    const leaky = { ...identity, userAgent: `${identity.userAgent} Electron/44.9.3` }
    const noHints = { userAgent: identity.userAgent }
    const extraKey = { ...identity, acceptLanguage: 'de' }
    const otherBrands = { ...identity, userAgentMetadata: { ...identity.userAgentMetadata, brands: [{ brand: 'Electron', version: '44' }] } }
    for (const params of [leaky, noHints, extraKey, otherBrands, {}]) {
      expect(refusal(() => checkCdpCommand(kind, method, params)).rule).toBe('pinned parameters')
    }
  })

  it('only names Erfana-known object groups when releasing', () => {
    expect(checkCdpCommand('tab', 'Runtime.releaseObjectGroup', { objectGroup: 'console' })).toBeTruthy()
    expect(() => checkCdpCommand('tab', 'Runtime.releaseObjectGroup', { objectGroup: 'x' })).toThrow(CdpRefusedError)
  })

  it.each(['Runtime.enable', 'Log.enable', 'DOM.enable', 'Debugger.resume', 'Overlay.hideHighlight'])(
    'refuses any parameter on the parameterless %s',
    method => {
      expect(checkCdpCommand('tab', method)).toEqual({})
      expect(refusal(() => checkCdpCommand('tab', method, { extra: 1 })).rule).toBe('unexpected parameter extra')
    }
  )

  it('refuses params that are not plain JSON', () => {
    expect(refusal(() => checkCdpCommand('tab', 'Runtime.enable', [] as unknown)).rule).toBe('parameters are not an object')
    expect(refusal(() => checkCdpCommand('tab', 'Runtime.enable', 'x' as unknown)).rule).toBe('parameters are not an object')
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(refusal(() => checkCdpCommand('tab', 'Runtime.enable', cyclic)).rule).toBe('parameters are not plain JSON')
    expect(refusal(() => checkCdpCommand('tab', 'Emulation.setFocusEmulationEnabled', { enabled: true, f: () => 1 })).rule).toBe(
      'parameters are not plain JSON'
    )
    expect(refusal(() => checkCdpCommand('tab', 'DOM.getBoxModel', { nodeId: Number.NaN })).rule).toBe('parameters are not plain JSON')
  })

  it('sends a copy, so a later change to the caller object cannot reach the wire', () => {
    const params = { enabled: true }
    const sent = checkCdpCommand('tab', 'Emulation.setFocusEmulationEnabled', params)
    params.enabled = false
    expect(sent).toEqual({ enabled: true })
    expect(sent).not.toBe(params)
  })

  it('jsonEqual compares JSON values regardless of key order', () => {
    expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(jsonEqual([1, 2], [1])).toBe(false)
    expect(jsonEqual([1], { 0: 1 })).toBe(false)
    expect(jsonEqual({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false)
    expect(jsonEqual(1, '1')).toBe(false)
  })
})

/** A child target's session key (a frame or a worker). */
const CHILD = 'child-session-1'
/** A session whose only recorded Erfana isolated world is context 7. */
const ERFANA_WORLD_7: CdpCheckContext = { isErfanaWorld: (id) => id === 7 }

describe('cdpAllowList – device emulation (#499, 025-NFR-001)', () => {
  describe('device emulation params are pinned', () => {
    it.each(['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const)('accepts the %s metrics exactly, at scales 1, 0.5 and the floor', profile => {
      for (const scale of [1, 0.5, MIN_FIT_SCALE]) {
        const params = deviceMetricsParams(profile, scale)
        expect(checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', params)).toEqual(params)
      }
    })

    it.each([
      ['a scale below the floor', { scale: 0.0499 }, 'parameter scale'],
      ['a zero scale', { scale: 0 }, 'parameter scale'],
      ['a scale above 1', { scale: 1.0001 }, 'parameter scale'],
      ['a scale given as a string', { scale: '0.5' }, 'parameter scale'],
      ['an extra key', { scale: 0.5, fitWindow: true }, 'pinned parameters'],
      ['a changed width', { scale: 0.5, width: 391 }, 'pinned parameters'],
      ['a changed pixel ratio', { scale: 0.5, deviceScaleFactor: 2 }, 'pinned parameters'],
      ['mobile false', { scale: 0.5, mobile: false }, 'pinned parameters'],
      ['dontSetVisibleSize false', { scale: 0.5, dontSetVisibleSize: false }, 'pinned parameters'],
      ['a landscape orientation', { scale: 0.5, screenOrientation: { type: 'landscapePrimary', angle: 90 } }, 'pinned parameters'],
      ["the tablet's width on the phone's metrics", { scale: 0.5, width: DEVICE_METRICS_BASE.tablet.width }, 'pinned parameters']
    ])('refuses %s', (_name, change, rule) => {
      const params = { ...DEVICE_METRICS_BASE.phone, ...change }
      expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', params)).rule).toBe(rule)
    })

    it.each([
      ['a landscape size with the portrait orientation', { screenOrientation: { type: 'portraitPrimary', angle: 0 } }, 'pinned parameters'],
      ['the landscape orientation at angle 270', { screenOrientation: { type: 'landscapePrimary', angle: 270 } }, 'pinned parameters'],
      ['landscapeSecondary', { screenOrientation: { type: 'landscapeSecondary', angle: 90 } }, 'pinned parameters'],
      ['an unswapped screen', { screenWidth: 390, screenHeight: 844 }, 'pinned parameters'],
      ["the tablet's landscape size on the phone's", { width: 1024, height: 768, screenWidth: 1024, screenHeight: 768 }, 'pinned parameters'],
      ['a scale below the floor', { scale: 0.0499 }, 'parameter scale']
    ])('refuses Phone landscape with %s', (_name, change, rule) => {
      const params = { ...deviceMetricsParams('phoneLandscape', 0.5), ...change }
      expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', params)).rule).toBe(rule)
    })

    it('refuses Tablet landscape at the phone pixel ratio, and a landscape base on a child target', () => {
      const ratio3 = { ...deviceMetricsParams('tabletLandscape', 0.5), deviceScaleFactor: 3 }
      expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', ratio3)).rule).toBe('pinned parameters')
      for (const profile of ['phoneLandscape', 'tabletLandscape'] as const) {
        expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', deviceMetricsParams(profile, 0.5), CHILD)).rule).toBe(
          'top target only'
        )
      }
    })

    it('refuses a missing or non-finite scale', () => {
      expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', DEVICE_METRICS_BASE.phone)).rule).toBe(
        'parameter scale'
      )
      for (const scale of [Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', { ...DEVICE_METRICS_BASE.phone, scale })).rule
        ).toBe('parameters are not plain JSON')
      }
    })

    it('pins touch and mouse-as-touch to on or off, on any frame target', () => {
      for (const params of [TOUCH_ON, TOUCH_OFF]) {
        expect(checkCdpCommand('tab', 'Emulation.setTouchEmulationEnabled', params, CHILD)).toEqual(params)
      }
      for (const params of [EMIT_ON, EMIT_OFF]) {
        expect(checkCdpCommand('tab', 'Emulation.setEmitTouchEventsForMouse', params, CHILD)).toEqual(params)
      }
      for (const params of [{ enabled: true, maxTouchPoints: 5 }, { enabled: true }, { enabled: false, maxTouchPoints: 1 }, {}]) {
        expect(refusal(() => checkCdpCommand('tab', 'Emulation.setTouchEmulationEnabled', params)).rule).toBe('pinned parameters')
      }
      for (const params of [{ enabled: true, configuration: 'desktop' }, { enabled: true }, { enabled: 'yes' }]) {
        expect(refusal(() => checkCdpCommand('tab', 'Emulation.setEmitTouchEventsForMouse', params)).rule).toBe('pinned parameters')
      }
    })

    it('pins the safe-area override to no insets', () => {
      expect(checkCdpCommand('tab', 'Emulation.setSafeAreaInsetsOverride', SAFE_AREA_PARAMS)).toEqual({ insets: {} })
      for (const params of [{ insets: { top: 20 } }, {}, { insets: {}, extra: 1 }]) {
        expect(refusal(() => checkCdpCommand('tab', 'Emulation.setSafeAreaInsetsOverride', params)).rule).toBe('pinned parameters')
      }
    })

    it('takes no parameter on the metrics clear and the page-scale reset', () => {
      for (const method of ['Emulation.clearDeviceMetricsOverride', 'Emulation.resetPageScaleFactor']) {
        expect(checkCdpCommand('tab', method)).toEqual({})
        expect(refusal(() => checkCdpCommand('tab', method, { scale: 1 })).rule).toBe('unexpected parameter scale')
      }
    })
  })

  describe('the device-facts read', () => {
    it('accepts the pinned read in a recorded Erfana isolated world on the top target', () => {
      expect(checkCdpCommand('tab', 'Runtime.evaluate', deviceFactsEvaluateParams(7), TOP_TARGET, ERFANA_WORLD_7)).toEqual({
        ...DEVICE_FACTS_EVALUATE_PARAMS,
        contextId: 7
      })
    })

    it('SEC-3 refuses any other context: one the session did not record, or with no session context at all', () => {
      expect(refusal(() => checkCdpCommand('tab', 'Runtime.evaluate', deviceFactsEvaluateParams(8), TOP_TARGET, ERFANA_WORLD_7)).rule).toBe(
        'not an Erfana isolated world'
      )
      expect(refusal(() => checkCdpCommand('tab', 'Runtime.evaluate', deviceFactsEvaluateParams(7), TOP_TARGET)).rule).toBe(
        'not an Erfana isolated world'
      )
    })

    it.each([
      ['without a context', { ...DEVICE_FACTS_EVALUATE_PARAMS }],
      ['with a fractional context', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: 1.5 }],
      ['with a context given as a string', { ...DEVICE_FACTS_EVALUATE_PARAMS, contextId: '7' }],
      ['awaiting a promise', { ...DEVICE_FACTS_EVALUATE_PARAMS, awaitPromise: true, contextId: 7 }],
      ['with a changed expression', { ...DEVICE_FACTS_EVALUATE_PARAMS, expression: 'document.cookie', contextId: 7 }],
      ['with the command-line API', { ...DEVICE_FACTS_EVALUATE_PARAMS, includeCommandLineAPI: true, contextId: 7 }],
      ['as the hang probe with a context', { expression: '0', returnByValue: true, silent: true, contextId: 7 }]
    ])('refuses it %s', (_name, params) => {
      expect(refusal(() => checkCdpCommand('tab', 'Runtime.evaluate', params)).rule).toBe('pinned parameters')
    })

    it('is refused on a popup, which keeps the hang probe only', () => {
      expect(refusal(() => checkCdpCommand('popup', 'Runtime.evaluate', deviceFactsEvaluateParams(7))).rule).toBe('pinned parameters')
      expect(checkCdpCommand('popup', 'Runtime.evaluate', { expression: '0', returnByValue: true, silent: true })).toBeTruthy()
    })
  })

  describe('UA override is one of 3 identities', () => {
    it.each(['Emulation.setUserAgentOverride', 'Network.setUserAgentOverride'])('%s on a tab: desktop, phone or tablet, on any target', method => {
      for (const id of ['desktop', 'phone', 'tablet'] as const) {
        const identity = presentedIdentity(id)
        expect(checkCdpCommand('tab', method, identity)).toEqual(identity)
        expect(checkCdpCommand('tab', method, identity, CHILD)).toEqual(identity)
      }
    })

    it('refuses a fourth identity and every mix of two', () => {
      const phone = presentedIdentity('phone')
      const desktop = currentBrowserUserAgentOverride()
      for (const params of [
        { ...phone, userAgent: phone.userAgent.replace('iPhone OS 18_5', 'iPhone OS 17_0') },
        { ...desktop, userAgentMetadata: phone.userAgentMetadata },
        { ...phone, userAgentMetadata: { ...phone.userAgentMetadata, model: 'iPad' } },
        { ...phone, userAgentMetadata: { ...phone.userAgentMetadata, brands: [{ brand: 'Electron', version: '44' }] } },
        { userAgent: phone.userAgent },
        { userAgent: '' }
      ]) {
        expect(refusal(() => checkCdpCommand('tab', 'Emulation.setUserAgentOverride', params)).rule).toBe('pinned parameters')
      }
    })
  })

  describe('top-only methods refuse child targets', () => {
    it.each([
      ['Emulation.setDeviceMetricsOverride', deviceMetricsParams('phone', 0.5)],
      ['Emulation.clearDeviceMetricsOverride', undefined],
      ['Emulation.resetPageScaleFactor', undefined],
      ['Emulation.setSafeAreaInsetsOverride', SAFE_AREA_PARAMS],
      ['Runtime.evaluate', deviceFactsEvaluateParams(7)],
      ['Page.captureScreenshot', DEVICE_SCREENSHOT_PARAMS]
    ] as const)('%s', (method, params) => {
      expect(checkCdpCommand('tab', method, params, TOP_TARGET, ERFANA_WORLD_7)).toBeTruthy()
      expect(refusal(() => checkCdpCommand('tab', method, params, CHILD, ERFANA_WORLD_7)).rule).toBe('top target only')
    })

    it('#499 pins the device screenshot to a PNG with no clip, no beyond-viewport capture and no other format', () => {
      for (const params of [
        { format: 'jpeg' },
        { format: 'png', clip: { x: 0, y: 0, width: 10, height: 10, scale: 1 } },
        { format: 'png', captureBeyondViewport: true },
        { format: 'png', fromSurface: false },
        { format: 'png', quality: 50 },
        {}
      ]) {
        expect(refusal(() => checkCdpCommand('tab', 'Page.captureScreenshot', params, TOP_TARGET)).rule).toBe('pinned parameters')
      }
      expect(refusal(() => checkCdpCommand('popup', 'Page.captureScreenshot', DEVICE_SCREENSHOT_PARAMS)).rule).toBe('not allowed for the popup kind')
    })

    it('still checks the params of a top-only method before its target', () => {
      expect(refusal(() => checkCdpCommand('tab', 'Emulation.setDeviceMetricsOverride', deviceMetricsParams('phone', 0.01), TOP_TARGET)).rule).toBe(
        'parameter scale'
      )
    })
  })

  describe('popups get no device commands', () => {
    it.each([
      'Emulation.setDeviceMetricsOverride',
      'Emulation.clearDeviceMetricsOverride',
      'Emulation.resetPageScaleFactor',
      'Emulation.setTouchEmulationEnabled',
      'Emulation.setEmitTouchEventsForMouse',
      'Emulation.setSafeAreaInsetsOverride'
    ])('refuses %s', method => {
      expect(refusal(() => checkCdpCommand('popup', method, {})).rule).toBe('not allowed for the popup kind')
    })

    it.each(['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const)('refuses the %s metrics from a popup', profile => {
      expect(refusal(() => checkCdpCommand('popup', 'Emulation.setDeviceMetricsOverride', deviceMetricsParams(profile, 0.5))).rule).toBe(
        'not allowed for the popup kind'
      )
    })

    it.each(['Emulation.setUserAgentOverride', 'Network.setUserAgentOverride'])('%s on a popup: the desktop identity only', method => {
      expect(checkCdpCommand('popup', method, presentedIdentity('desktop'))).toBeTruthy()
      for (const id of ['phone', 'tablet'] as const) {
        expect(refusal(() => checkCdpCommand('popup', method, presentedIdentity(id))).rule).toBe('pinned parameters')
      }
    })
  })
})

describe('G-24: Select mode persistent outlines are pinned (engine plan S5, 04-security § 4.7)', () => {
  const LINE = { r: 118, g: 128, b: 255, a: 1 }
  const full = {
    outlineId: 'selected',
    backendNodeId: 42,
    style: { color: LINE, width: 2, inset: false },
    bubble: { offsetX: -24, offsetY: 0, size: 20, color: LINE, dotColor: { r: 255, g: 255, b: 255 } }
  }
  const set = (params: unknown): CdpRefusedError => refusal(() => checkCdpCommand('tab', 'Overlay.setPersistentOutline', params))

  it('accepts a backend node under the hover or selected id, with or without a style and a badge, at the bounds', () => {
    expect(checkCdpCommand('tab', 'Overlay.setPersistentOutline', full)).toEqual(full)
    expect(checkCdpCommand('tab', 'Overlay.setPersistentOutline', { outlineId: 'hover', backendNodeId: 1 })).toBeTruthy()
    for (const style of [{ width: 1 }, { width: 4 }, { width: 2.5 }, { color: { r: 0, g: 0, b: 0, a: 0 } }, {}]) {
      expect(checkCdpCommand('tab', 'Overlay.setPersistentOutline', { ...full, style }), JSON.stringify(style)).toBeTruthy()
    }
    for (const bubble of [{ offsetX: 10_000, offsetY: -10_000 }, { offsetX: 0, offsetY: 0, size: 12 }, { offsetX: 0, offsetY: 0, size: 32 }]) {
      expect(checkCdpCommand('tab', 'Overlay.setPersistentOutline', { ...full, bubble }), JSON.stringify(bubble)).toBeTruthy()
    }
  })

  it.each([
    ['nodeId', { ...full, nodeId: 7 }, 'unexpected parameter nodeId'],
    ['objectId', { ...full, objectId: '{"injectedScriptId":1,"id":2}' }, 'unexpected parameter objectId'],
    ['nodeId instead of backendNodeId', { outlineId: 'hover', nodeId: 7 }, 'unexpected parameter nodeId'],
    ['no node', { outlineId: 'hover' }, 'parameter backendNodeId'],
    ['backendNodeId 0', { ...full, backendNodeId: 0 }, 'parameter backendNodeId'],
    ['backendNodeId -1', { ...full, backendNodeId: -1 }, 'parameter backendNodeId'],
    ['backendNodeId 1.5', { ...full, backendNodeId: 1.5 }, 'parameter backendNodeId'],
    ['backendNodeId as text', { ...full, backendNodeId: '42' }, 'parameter backendNodeId'],
    ['another outline id', { ...full, outlineId: 'pwned' }, 'parameter outlineId'],
    ['an empty outline id', { ...full, outlineId: '' }, 'parameter outlineId'],
    ['a fill', { ...full, style: { ...full.style, fillColor: { r: 160, g: 168, b: 255, a: 0.2 } } }, 'parameter style'],
    ['width 0', { ...full, style: { width: 0 } }, 'parameter style'],
    ['width 5', { ...full, style: { width: 5 } }, 'parameter style'],
    ['width as text', { ...full, style: { width: '2' } }, 'parameter style'],
    ['inset as text', { ...full, style: { inset: 'yes' } }, 'parameter style'],
    ['red 256', { ...full, style: { color: { r: 256, g: 0, b: 0 } } }, 'parameter style'],
    ['green -1', { ...full, style: { color: { r: 0, g: -1, b: 0 } } }, 'parameter style'],
    ['blue 1.5', { ...full, style: { color: { r: 0, g: 0, b: 1.5 } } }, 'parameter style'],
    ['alpha 1.1', { ...full, style: { color: { ...LINE, a: 1.1 } } }, 'parameter style'],
    ['a colour with no blue', { ...full, style: { color: { r: 0, g: 0 } } }, 'parameter style'],
    ['a style that is not an object', { ...full, style: 'thick' }, 'parameter style'],
    ['offset past 10,000', { ...full, bubble: { offsetX: 10_001, offsetY: 0 } }, 'parameter bubble'],
    ['offset past -10,000', { ...full, bubble: { offsetX: 0, offsetY: -10_001 } }, 'parameter bubble'],
    ['no offsetX', { ...full, bubble: { offsetY: 0 } }, 'parameter bubble'],
    ['size 11', { ...full, bubble: { offsetX: 0, offsetY: 0, size: 11 } }, 'parameter bubble'],
    ['size 33', { ...full, bubble: { offsetX: 0, offsetY: 0, size: 33 } }, 'parameter bubble'],
    ['a dot colour out of range', { ...full, bubble: { offsetX: 0, offsetY: 0, dotColor: { r: 300, g: 0, b: 0 } } }, 'parameter bubble'],
    ['an extra badge key', { ...full, bubble: { offsetX: 0, offsetY: 0, onClick: 'x' } }, 'parameter bubble'],
    ['an extra key', { ...full, extra: true }, 'unexpected parameter extra']
  ])('refuses setPersistentOutline with %s', (_name, params, rule) => {
    expect(set(params).rule).toBe(rule)
  })

  it('refuses values JSON cannot carry (NaN, Infinity) before any range check', () => {
    expect(set({ ...full, style: { width: Number.NaN } }).rule).toBe('parameters are not plain JSON')
    expect(set({ ...full, bubble: { offsetX: Number.POSITIVE_INFINITY, offsetY: 0 } }).rule).toBe('parameters are not plain JSON')
  })

  it('clears all outlines or one by its id, nothing else', () => {
    expect(checkCdpCommand('tab', 'Overlay.clearPersistentOutlines')).toEqual({})
    for (const outlineId of ['hover', 'selected']) {
      expect(checkCdpCommand('tab', 'Overlay.clearPersistentOutlines', { outlineId })).toEqual({ outlineId })
    }
    for (const params of [{ outlineId: 'other' }, { outlineId: 1 }, { outlineId: 'hover', all: true }]) {
      expect(() => checkCdpCommand('tab', 'Overlay.clearPersistentOutlines', params), JSON.stringify(params)).toThrow(CdpRefusedError)
    }
  })

  it('hides or shows the outlines with a boolean only', () => {
    for (const hidden of [true, false]) expect(checkCdpCommand('tab', 'Overlay.setPersistentOutlinesHidden', { hidden })).toEqual({ hidden })
    for (const params of [{}, { hidden: 1 }, { hidden: 'true' }, { hidden: true, outlineId: 'hover' }]) {
      expect(() => checkCdpCommand('tab', 'Overlay.setPersistentOutlinesHidden', params), JSON.stringify(params)).toThrow(CdpRefusedError)
    }
  })

  it('never allows the read-back test command, with any parameters, on any kind', () => {
    for (const kind of ['tab', 'popup'] as const) {
      expect(refusal(() => checkCdpCommand(kind, 'Overlay.getPersistentOutlinesForTest')).rule).toBe(`not allowed for the ${kind} kind`)
    }
  })
})

describe('cdpPinned – the device values (#499)', () => {
  it('builds each profile\'s metrics from the profile, frozen, with the floor at 0.05', () => {
    expect(MIN_FIT_SCALE).toBe(0.05)
    expect(DEVICE_METRICS_BASE.phone).toEqual({
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844,
      positionX: 0,
      positionY: 0,
      dontSetVisibleSize: true,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    })
    expect(DEVICE_METRICS_BASE.tablet).toMatchObject({ width: 768, height: 1024, deviceScaleFactor: 2, screenWidth: 768, screenHeight: 1024 })
    expect(DEVICE_METRICS_BASE.phoneLandscape).toEqual({
      ...DEVICE_METRICS_BASE.phone,
      width: 844,
      height: 390,
      screenWidth: 844,
      screenHeight: 390,
      screenOrientation: { type: 'landscapePrimary', angle: 90 }
    })
    expect(DEVICE_METRICS_BASE.tabletLandscape).toEqual({
      ...DEVICE_METRICS_BASE.tablet,
      width: 1024,
      height: 768,
      screenWidth: 1024,
      screenHeight: 768,
      screenOrientation: { type: 'landscapePrimary', angle: 90 }
    })
    expect(Object.keys(DEVICE_METRICS_BASE)).toEqual(['phone', 'phoneLandscape', 'tablet', 'tabletLandscape'])
    for (const base of Object.values(DEVICE_METRICS_BASE)) {
      // Exactly the ten pinned keys; the allow-list adds the scale only.
      expect(Object.keys(base).sort()).toEqual(
        ['deviceScaleFactor', 'dontSetVisibleSize', 'height', 'mobile', 'positionX', 'positionY', 'screenHeight', 'screenOrientation', 'screenWidth', 'width'].sort()
      )
      expect(Object.isFrozen(base)).toBe(true)
      expect(Object.isFrozen(base.screenOrientation)).toBe(true)
    }
    expect(deviceMetricsParams('tablet', 0.5)).toEqual({ ...DEVICE_METRICS_BASE.tablet, scale: 0.5 })
  })

  it('pins the touch, safe-area and facts values, frozen', () => {
    expect([TOUCH_ON, TOUCH_OFF, EMIT_ON, EMIT_OFF, SAFE_AREA_PARAMS, DEVICE_FACTS_EVALUATE_PARAMS].every(Object.isFrozen)).toBe(true)
    expect(TOUCH_ON).toEqual({ enabled: true, maxTouchPoints: 1 })
    expect(EMIT_ON).toEqual({ enabled: true, configuration: 'mobile' })
    expect(DEVICE_FACTS_EVALUATE_PARAMS).toMatchObject({ returnByValue: true, awaitPromise: false, silent: true })
    expect(Object.isFrozen(deviceFactsEvaluateParams(3))).toBe(true)
  })
})
