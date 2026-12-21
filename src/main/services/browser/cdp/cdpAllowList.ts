// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The CDP method allow-list and parameter pinning (spec 025 solution design
 * § 5, 025-NFR-001 bullet 2, panel finding S23).
 *
 * One frozen rule table per session kind. A method not in the kind's table is
 * refused; a method in it is refused unless its parameters have exactly the
 * allowed keys, each of the allowed type, and every pinned value. The
 * parameters are copied before the check and the copy is what gets sent, so
 * nothing can change between check and send.
 *
 * The tab and popup kinds have separate tables (#499 plan § 2): the device
 * emulation methods are in the tab table only, and a popup may present the
 * desktop identity only. The device metrics are the four pinned profiles (two
 * devices, each portrait and landscape) and the identities still three
 * (desktop, phone, tablet). Device metrics, the page-scale reset, the safe-area
 * override and the device-facts read go to the top target only, as in
 * Chrome's `DeviceModeModel`; the check takes the target's session key. The
 * device-size screenshot (`Page.captureScreenshot`, pinned to a PNG with no
 * clip) is top-only too.
 *
 * Beyond the § 5 table: `Runtime.disable`, `Log.disable` and `Network.disable`,
 * which the flood budget needs to turn a target's logs off (§ 5, S-14). The
 * live pick highlight is `Overlay.highlightQuad` with its fill pinned to none
 * (ADR 0007 decision 6, owner decision Q2); `Overlay.highlightNode` – fill,
 * band and engine label – is not on the list.
 *
 * `Runtime.getProperties` (tab kind only) is pinned to own properties, no
 * accessor-only listing and no preview: the inspector reads stored values and
 * lists an accessor's getter without calling it, so no page code runs. Its one
 * use is the stack text of the React 19 `_debugStack` error handle, which
 * Electron 46's V8 no longer puts in the handle's description
 * (`pick/pickCdp.ts` `callErrorDescription`; electron-46-breaking-changes.md
 * row 46-10).
 *
 * Select mode's persistent outlines (engine plan S5, `04-security.md` § 4.7, tab
 * kind only): `Overlay.setPersistentOutline` names its node by
 * `backendNodeId` only – never `nodeId` or `objectId` – under the `hover` or
 * `selected` id, with bounded widths, offsets and 0–255 colours and no fill;
 * `Overlay.clearPersistentOutlines` and `Overlay.setPersistentOutlinesHidden`
 * take only their own parameter. `Overlay.getPersistentOutlinesForTest` is
 * never allowed. These commands exist only on the own engine with the outline
 * patch; `cdpOutlineSupport.ts` asks once whether they do.
 */
import {
  AUTO_ATTACH_PARAMS,
  CDP_OBJECT_GROUPS,
  CDP_PAGE_FUNCTIONS,
  DEVICE_FACTS_EVALUATE_PARAMS,
  DEVICE_METRICS_BASE,
  DEVICE_SCREENSHOT_PARAMS,
  EMIT_OFF,
  EMIT_ON,
  HANG_PROBE_EVALUATE_PARAMS,
  ISOLATED_WORLD_NAME,
  MIN_FIT_SCALE,
  NETWORK_ENABLE_PARAMS,
  NO_FILL,
  PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX,
  PERSISTENT_OUTLINE_BUBBLE_SIZE,
  PERSISTENT_OUTLINE_IDS,
  PERSISTENT_OUTLINE_WIDTH,
  QUAD_LENGTH,
  SAFE_AREA_PARAMS,
  TOUCH_OFF,
  TOUCH_ON
} from './cdpPinned'
import { isRecord, TOP_TARGET, type CdpParams } from './cdpTypes'
import { IDENTITY_IDS, presentedIdentity } from '../site/browserUserAgent'

export type CdpSessionKind = 'tab' | 'popup'

/** Thrown for a method or parameter set the allow-list refuses. Never sent. */
export class CdpRefusedError extends Error {
  constructor(
    readonly method: string,
    readonly rule: string
  ) {
    super(`CDP command refused: ${method} (${rule})`)
    this.name = 'CdpRefusedError'
  }
}

type Pred = (value: unknown) => boolean
/** Which target a command goes to: the top one, or a child (frame, worker). */
type TargetKind = 'top' | 'child'
/** Returns null when the params pass, or the rule that refused them. */
/** What a check may ask of the session it guards (#499 SEC-3). */
export interface CdpCheckContext {
  /** Whether `contextId` is one of Erfana's isolated worlds on the top target, for the document now shown. */
  isErfanaWorld(contextId: number): boolean
}

type ParamsCheck = (params: CdpParams, target?: TargetKind, context?: CdpCheckContext) => string | null

const TOP_ONLY_RULE = 'top target only'

const str: Pred = v => typeof v === 'string'
const nonEmptyStr: Pred = v => typeof v === 'string' && v.length > 0
const bool: Pred = v => typeof v === 'boolean'
const int: Pred = v => Number.isSafeInteger(v)
const is =
  (expected: unknown): Pred =>
  v =>
    v === expected
const oneOf =
  (allowed: readonly unknown[]): Pred =>
  v =>
    allowed.includes(v)

/** True when `a` and `b` are equal JSON values (key order ignored). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && jsonEqual(a[k], b[k]))
}

/** Exactly these keys, each passing its predicate; `optional` keys may be absent. */
function shape(required: Record<string, Pred>, optional: Record<string, Pred> = {}): ParamsCheck {
  return params => {
    for (const key of Object.keys(params)) {
      if (!Object.hasOwn(required, key) && !Object.hasOwn(optional, key)) return `unexpected parameter ${key}`
    }
    for (const [key, ok] of Object.entries(required)) {
      if (!Object.hasOwn(params, key) || !ok(params[key])) return `parameter ${key}`
    }
    for (const [key, ok] of Object.entries(optional)) {
      if (Object.hasOwn(params, key) && !ok(params[key])) return `parameter ${key}`
    }
    return null
  }
}

const noParams = shape({})

/** The params must equal `pinned` exactly. */
function pinned(value: unknown): ParamsCheck {
  return params => (jsonEqual(params, value) ? null : 'pinned parameters')
}

/** The params must equal one of `values` exactly. */
function oneOfPinned(values: readonly unknown[]): ParamsCheck {
  return params => (values.some(v => jsonEqual(params, v)) ? null : 'pinned parameters')
}

/** `check`, for the top target only; an unnamed target counts as a child. */
function topOnly(check: ParamsCheck): ParamsCheck {
  return (params, target) => (target === 'top' ? check(params, target) : TOP_ONLY_RULE)
}

const nodeRef = { nodeId: int, backendNodeId: int, objectId: nonEmptyStr }

const rgba: Pred = v =>
  isRecord(v) &&
  shape({ r: int, g: int, b: int }, { a: v2 => typeof v2 === 'number' && v2 >= 0 && v2 <= 1 })(v) === null

/** No fill: the live highlight is an outline only (ADR 0007 decision 6, owner decision Q2). */
const noFill: Pred = v => jsonEqual(v, NO_FILL)

/** One quad: eight finite numbers. */
const quad: Pred = v => Array.isArray(v) && v.length === QUAD_LENGTH && v.every(n => typeof n === 'number' && Number.isFinite(n))

/** Primitive call arguments only: `{ value }` with a string, number, boolean or null. */
const callArguments: Pred = v =>
  Array.isArray(v) &&
  v.length <= 4 &&
  v.every(a => isRecord(a) && shape({ value: x => x === null || ['string', 'number', 'boolean'].includes(typeof x) })(a) === null)

/** A registered page function, its pinned side-effect flag, no gesture, no awaited promise. */
const callFunctionOn: ParamsCheck = params => {
  const fn = CDP_PAGE_FUNCTIONS.find(f => f.source === params.functionDeclaration)
  if (!fn) return 'function not in the registry'
  // A function pinned to `throwOnSideEffect: true` must say so; one pinned to
  // false may omit it (false is the protocol default).
  const sideEffect: Record<string, Pred> = fn.throwOnSideEffect ? { throwOnSideEffect: is(true) } : {}
  const optionalSideEffect: Record<string, Pred> = fn.throwOnSideEffect ? {} : { throwOnSideEffect: is(false) }
  return shape(
    { functionDeclaration: str, objectId: nonEmptyStr, ...sideEffect },
    {
      ...optionalSideEffect,
      arguments: callArguments,
      returnByValue: bool,
      silent: bool,
      objectGroup: oneOf(CDP_OBJECT_GROUPS),
      userGesture: is(false),
      awaitPromise: is(false)
    }
  )(params)
}

/** `DOM.getDocument` depth 0 or 1 only – never -1 (ADR 0007 decision 3). */
const shallowDepth: Pred = v => v === 0 || v === 1

/** A popup presents this process's desktop identity only (025-FR-024, `site/browserUserAgent.ts`). */
const desktopIdentityOnly: ParamsCheck = pinned(presentedIdentity('desktop'))

/** A tab presents one of the three identities and nothing else (025-FR-024, #499). */
const tabIdentity: ParamsCheck = oneOfPinned(IDENTITY_IDS.map(presentedIdentity))

/**
 * The hang probe (025-FR-056) on any target, or the device-facts read (#499)
 * on the top target only: its pinned flags plus a required integer
 * `contextId` that the session recorded as an Erfana isolated world for the
 * document now shown (`cdpIsolatedWorlds.ts`) – never the page's own.
 */
const evaluate: ParamsCheck = (params, target, context) => {
  if (jsonEqual(params, HANG_PROBE_EVALUATE_PARAMS)) return null
  const { contextId, ...flags } = params
  if (!jsonEqual(flags, DEVICE_FACTS_EVALUATE_PARAMS) || !int(contextId)) return 'pinned parameters'
  if (target !== 'top') return TOP_ONLY_RULE
  return context?.isErfanaWorld(contextId as number) === true ? null : 'not an Erfana isolated world'
}

const fitScale: Pred = v => typeof v === 'number' && Number.isFinite(v) && v >= MIN_FIT_SCALE && v <= 1

/** A finite number in [`min`, `max`]. */
const within =
  (min: number, max: number): Pred =>
  v =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** A colour as `DOM.RGBA` with every channel an integer 0–255 and alpha 0–1 (the protocol type takes any number). */
const channel: Pred = v => int(v) && within(0, 255)(v)
const rgba255: Pred = v => isRecord(v) && shape({ r: channel, g: channel, b: channel }, { a: within(0, 1) })(v) === null

/** An object whose keys pass `check`. */
const nested =
  (check: ParamsCheck): Pred =>
  v =>
    isRecord(v) && check(v) === null

/** The outline's look: line colour, width, inset. No `fillColor` – the outline is a line only (ADR 0007 decision 6, Q2). */
const outlineStyle = nested(shape({}, { color: rgba255, width: within(PERSISTENT_OUTLINE_WIDTH.min, PERSISTENT_OUTLINE_WIDTH.max), inset: bool }))

const bubbleOffset = within(-PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX, PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX)

/** The three-dot badge: required offsets, then size and colours. */
const outlineBubble = nested(
  shape(
    { offsetX: bubbleOffset, offsetY: bubbleOffset },
    { size: within(PERSISTENT_OUTLINE_BUBBLE_SIZE.min, PERSISTENT_OUTLINE_BUBBLE_SIZE.max), color: rgba255, dotColor: rgba255 }
  )
)

const outlineId = oneOf(PERSISTENT_OUTLINE_IDS)

/** A backend node id: a positive integer. The patch refuses a node outside this target's frame tree itself. */
const backendNodeId: Pred = v => int(v) && (v as number) > 0

/** A profile's metrics exactly, with a fit `scale` in [MIN_FIT_SCALE, 1] (#499 plan § 1.7, § 2). */
const deviceMetrics: ParamsCheck = params => {
  const { scale, ...base } = params
  if (!fitScale(scale)) return 'parameter scale'
  return Object.values(DEVICE_METRICS_BASE).some(b => jsonEqual(base, b)) ? null : 'pinned parameters'
}

/** Rules both kinds share, identity aside. */
const BASE_RULES: Readonly<Record<string, ParamsCheck>> = {
  'Target.setAutoAttach': pinned(AUTO_ATTACH_PARAMS),
  'Runtime.enable': noParams,
  'Runtime.disable': noParams,
  'Runtime.runIfWaitingForDebugger': noParams,
  'Runtime.evaluate': pinned(HANG_PROBE_EVALUATE_PARAMS),
  'Runtime.releaseObjectGroup': shape({ objectGroup: oneOf(CDP_OBJECT_GROUPS) }),
  'Runtime.discardConsoleEntries': noParams,
  'Log.enable': noParams,
  'Log.disable': noParams,
  'Network.enable': pinned(NETWORK_ENABLE_PARAMS),
  'Network.disable': noParams,
  'Page.enable': noParams,
  'Page.handleJavaScriptDialog': shape({ accept: bool }, { promptText: str })
}

/** The popup table: the base rules and the desktop identity – no device method. */
const POPUP_RULES: Readonly<Record<string, ParamsCheck>> = {
  ...BASE_RULES,
  'Network.setUserAgentOverride': desktopIdentityOnly,
  'Emulation.setUserAgentOverride': desktopIdentityOnly
}

/** The tab table: the base rules, three identities, the device-facts read, pick reads, highlight, focus emulation, freeze, device emulation. */
const TAB_RULES: Readonly<Record<string, ParamsCheck>> = {
  ...BASE_RULES,
  'Runtime.evaluate': evaluate,
  'Network.setUserAgentOverride': tabIdentity,
  'Emulation.setUserAgentOverride': tabIdentity,
  'Emulation.setDeviceMetricsOverride': topOnly(deviceMetrics),
  'Emulation.clearDeviceMetricsOverride': topOnly(noParams),
  'Emulation.resetPageScaleFactor': topOnly(noParams),
  'Emulation.setSafeAreaInsetsOverride': topOnly(pinned(SAFE_AREA_PARAMS)),
  'Page.captureScreenshot': topOnly(pinned(DEVICE_SCREENSHOT_PARAMS)),
  'Emulation.setTouchEmulationEnabled': oneOfPinned([TOUCH_ON, TOUCH_OFF]),
  'Emulation.setEmitTouchEventsForMouse': oneOfPinned([EMIT_ON, EMIT_OFF]),
  'Runtime.callFunctionOn': callFunctionOn,
  'Runtime.getProperties': shape(
    { objectId: nonEmptyStr, ownProperties: is(true) },
    { accessorPropertiesOnly: is(false), generatePreview: is(false), nonIndexedPropertiesOnly: is(true) }
  ),
  'Page.getFrameTree': noParams,
  'Page.getLayoutMetrics': noParams,
  'Page.createIsolatedWorld': shape({ frameId: nonEmptyStr, worldName: is(ISOLATED_WORLD_NAME) }, { grantUniveralAccess: is(false) }),
  'DOM.enable': noParams,
  'DOM.disable': noParams,
  'DOM.getDocument': shape({}, { depth: shallowDepth, pierce: is(false) }),
  'DOM.getNodeForLocation': shape(
    // Required: each caller names its rule – false for the pick (click), true for the read-only covered-by check
    // (ADR 0007 decision 4, amended 2026-11-05).
    { x: int, y: int, ignorePointerEventsNone: bool },
    { includeUserAgentShadowDOM: bool }
  ),
  'DOM.describeNode': shape({}, { ...nodeRef, depth: shallowDepth, pierce: is(false) }),
  'DOM.getBoxModel': shape({}, nodeRef),
  'DOM.getContentQuads': shape({}, nodeRef),
  'DOM.resolveNode': shape({}, { nodeId: int, backendNodeId: int, objectGroup: oneOf(CDP_OBJECT_GROUPS), executionContextId: int }),
  'DOM.querySelectorAll': shape({ nodeId: int, selector: nonEmptyStr }),
  'DOM.getFrameOwner': shape({ frameId: nonEmptyStr }),
  'CSS.enable': noParams,
  'CSS.disable': noParams,
  'CSS.getComputedStyleForNode': shape({ nodeId: int }),
  'CSS.getMatchedStylesForNode': shape({ nodeId: int }),
  'Overlay.enable': noParams,
  'Overlay.disable': noParams,
  'Overlay.highlightQuad': shape({ quad, color: noFill, outlineColor: rgba }),
  'Overlay.hideHighlight': noParams,
  'Overlay.setPersistentOutline': shape({ outlineId, backendNodeId }, { style: outlineStyle, bubble: outlineBubble }),
  'Overlay.clearPersistentOutlines': shape({}, { outlineId }),
  'Overlay.setPersistentOutlinesHidden': shape({ hidden: bool }),
  'Emulation.setFocusEmulationEnabled': shape({ enabled: bool }),
  'Debugger.enable': noParams,
  'Debugger.pause': noParams,
  'Debugger.resume': noParams,
  'Debugger.disable': noParams
}

const RULES: Readonly<Record<CdpSessionKind, ReadonlyMap<string, ParamsCheck>>> = Object.freeze({
  tab: new Map(Object.entries(TAB_RULES)),
  popup: new Map(Object.entries(POPUP_RULES))
})

/** The methods a session of `kind` may send, sorted (for the pinning tests). */
export function allowedMethods(kind: CdpSessionKind): readonly string[] {
  return [...RULES[kind].keys()].sort()
}

/** Domains enabled only while pick mode is on (ADR 0007 decision 2). */
export const PICK_ONLY_DOMAINS: readonly string[] = Object.freeze(['DOM', 'CSS', 'Overlay'])

/** Copies `params` as plain JSON; refuses anything that is not (functions, cycles, class instances). */
function plainCopy(method: string, params: unknown): CdpParams {
  if (params === undefined) return {}
  if (!isRecord(params)) throw new CdpRefusedError(method, 'parameters are not an object')
  try {
    const copy: unknown = JSON.parse(JSON.stringify(params))
    if (isRecord(copy) && jsonEqual(copy, params)) return copy
  } catch {
    // fall through to the refusal
  }
  throw new CdpRefusedError(method, 'parameters are not plain JSON')
}

/**
 * The params to send for `method` to the target `sessionKey` (default: the
 * top target) of a session of `kind`: a checked plain copy of `params`.
 *
 * `context` answers what only the session knows (its isolated worlds); without it a rule that needs it refuses.
 *
 * @throws CdpRefusedError when the method is not allowed for `kind`, when the
 *   params do not match its rule, or when a top-only method names a child
 */
export function checkCdpCommand(
  kind: CdpSessionKind,
  method: string,
  params?: unknown,
  sessionKey: string = TOP_TARGET,
  context?: CdpCheckContext
): CdpParams {
  const rule = RULES[kind].get(method)
  if (!rule) throw new CdpRefusedError(method, `not allowed for the ${kind} kind`)
  const copy = plainCopy(method, params)
  const refusal = rule(copy, sessionKey === TOP_TARGET ? 'top' : 'child', context)
  if (refusal !== null) throw new CdpRefusedError(method, refusal)
  return copy
}
