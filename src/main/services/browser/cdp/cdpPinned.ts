// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The fixed values the CDP allow-list pins (spec 025 solution design § 5,
 * panel finding S23, ADR 0007 decisions 3, 6 and 10, ADR 0008 decision 3).
 *
 * Everything here is frozen. A new page function or a new pinned value is a
 * reviewed edit to this file; no caller can build one at run time.
 */

import { PICK_PAGE_FUNCTIONS } from './cdpPickFunctions'
import { PICK_FIRST_CHILD } from './cdpPickWalkFunctions'
import { DEVICE_PROFILES, type DeviceProfile, type DeviceProfileId } from '../../../../shared/browser/deviceProfiles'

/** A function Erfana may run in a page through `Runtime.callFunctionOn`. */
export interface CdpPageFunction {
  /** Stable name for logs and tests. */
  readonly name: string
  /** The exact `functionDeclaration` sent. */
  readonly source: string
  /** The `throwOnSideEffect` value pinned for this function. */
  readonly throwOnSideEffect: boolean
}

/** Longest outer HTML read from the page, in UTF-16 units: one past the context file's 20,000 cap, so the cut is detectable (ADR 0007 decision 3). */
export const OUTER_HTML_READ_MAX_CODE_UNITS = 20_001

/**
 * Outer HTML cut in the page before it crosses the protocol (ADR 0007
 * decision 3). Run in the isolated world with `this` bound to the element.
 * `throwOnSideEffect: true` per ADR 0008 decision 3; the commit-8 probe must
 * confirm the `outerHTML` getter passes V8's side-effect check (inferred).
 */
export const OUTER_HTML_CUT: CdpPageFunction = Object.freeze({
  name: 'outerHtmlCut',
  source: `function () { const html = this.outerHTML; return typeof html === 'string' ? html.slice(0, ${OUTER_HTML_READ_MAX_CODE_UNITS}) : '' }`,
  throwOnSideEffect: true
})

/**
 * Every function `Runtime.callFunctionOn` may carry, compared by exact source:
 * the outer-HTML cut and the pick reads, including the React lookup (ADR 0007
 * decision 10), of `cdpPickFunctions.ts` (solution design § 13, commit 14),
 * and Select mode's Down read (`cdpPickWalkFunctions.ts`).
 */
export const CDP_PAGE_FUNCTIONS: readonly CdpPageFunction[] = Object.freeze([OUTER_HTML_CUT, ...PICK_PAGE_FUNCTIONS, PICK_FIRST_CHILD])

/** The isolated world Erfana's reads run in (`Page.createIsolatedWorld`). */
export const ISOLATED_WORLD_NAME = 'erfana-pick'

/** Object groups Erfana may name: the page's console objects, and Erfana's own pick reads. */
export const CONSOLE_OBJECT_GROUP = 'console'
export const PICK_OBJECT_GROUP = 'erfana-pick'
export const CDP_OBJECT_GROUPS: readonly string[] = Object.freeze([CONSOLE_OBJECT_GROUP, PICK_OBJECT_GROUP])

/** The only `Target.setAutoAttach` parameters (ADR 0007 decision 1). */
export const AUTO_ATTACH_PARAMS = Object.freeze({ autoAttach: true, waitForDebuggerOnStart: true, flatten: true })

/** The only `Runtime.evaluate` parameters: the hang probe (025-FR-056). */
export const HANG_PROBE_EVALUATE_PARAMS = Object.freeze({ expression: '0', returnByValue: true, silent: true })

/**
 * The device-facts read (#499, 025-FR-013): what the page reports as its
 * screen, pixel ratio, user agent, touch points and viewport, in this order.
 * Run in Erfana's isolated world (`contextId` required, added per call), never
 * while the page is frozen (ADR 0008).
 */
export const DEVICE_FACTS_EXPRESSION =
  '[screen.width, screen.height, devicePixelRatio, navigator.userAgent, navigator.maxTouchPoints, innerWidth, innerHeight]'

/** The pinned `Runtime.evaluate` flags of the device-facts read, without its `contextId`. */
export const DEVICE_FACTS_EVALUATE_PARAMS = Object.freeze({
  expression: DEVICE_FACTS_EXPRESSION,
  returnByValue: true,
  awaitPromise: false,
  silent: true
})

/** The device-facts read in the isolated world `contextId`. */
export function deviceFactsEvaluateParams(contextId: number): Readonly<typeof DEVICE_FACTS_EVALUATE_PARAMS & { contextId: number }> {
  return Object.freeze({ ...DEVICE_FACTS_EVALUATE_PARAMS, contextId })
}

/**
 * The smallest fit scale ever sent (#499 plan § 1.7, QG-4b X7). Below it the
 * page view is detached instead, so the allow-list can refuse anything
 * smaller.
 */
export const MIN_FIT_SCALE = 0.05

/** `Emulation.setDeviceMetricsOverride` without `scale`, as Chrome's device mode sends it (`dontSetVisibleSize`: the page draws inside its own view only). */
export interface DeviceMetricsBase {
  readonly width: number
  readonly height: number
  readonly deviceScaleFactor: number
  readonly mobile: true
  readonly screenWidth: number
  readonly screenHeight: number
  readonly positionX: 0
  readonly positionY: 0
  readonly dontSetVisibleSize: true
  readonly screenOrientation: DeviceProfile['screenOrientation']
}

function metricsBase(profile: DeviceProfile): DeviceMetricsBase {
  return Object.freeze({
    width: profile.width,
    height: profile.height,
    deviceScaleFactor: profile.deviceScaleFactor,
    mobile: true,
    screenWidth: profile.width,
    screenHeight: profile.height,
    positionX: 0,
    positionY: 0,
    dontSetVisibleSize: true,
    screenOrientation: Object.freeze({ ...profile.screenOrientation })
  })
}

/**
 * The only device metrics, by profile – two devices, each portrait and landscape, every base with its own
 * size, screen and orientation; the allow-list adds `scale` in [{@link MIN_FIT_SCALE}, 1].
 */
export const DEVICE_METRICS_BASE: Readonly<Record<DeviceProfileId, DeviceMetricsBase>> = Object.freeze({
  phone: metricsBase(DEVICE_PROFILES.phone),
  phoneLandscape: metricsBase(DEVICE_PROFILES.phoneLandscape),
  tablet: metricsBase(DEVICE_PROFILES.tablet),
  tabletLandscape: metricsBase(DEVICE_PROFILES.tabletLandscape)
})

/** The `Emulation.setDeviceMetricsOverride` parameters for `profile` at `scale`. */
export function deviceMetricsParams(profile: DeviceProfileId, scale: number): Readonly<DeviceMetricsBase & { scale: number }> {
  return Object.freeze({ ...DEVICE_METRICS_BASE[profile], scale })
}

/** `Emulation.setTouchEmulationEnabled`: on with one touch point (DevTools' value), or off. */
export const TOUCH_ON = Object.freeze({ enabled: true, maxTouchPoints: 1 })
export const TOUCH_OFF = Object.freeze({ enabled: false })

/** `Emulation.setEmitTouchEventsForMouse`: mouse input becomes touch, as in DevTools' mobile mode, or not. */
export const EMIT_ON = Object.freeze({ enabled: true, configuration: 'mobile' })
export const EMIT_OFF = Object.freeze({ enabled: false })

/**
 * `Page.captureScreenshot` of the device-size image (#499 plan § 3): PNG, no clip (a clip hung for 5 s), no
 * beyond-viewport capture. Sent only while the page view is out of the window – the capture draws the page at
 * device size for a moment – and never while the page is frozen.
 */
export const DEVICE_SCREENSHOT_PARAMS = Object.freeze({ format: 'png' })

/** `Emulation.setSafeAreaInsetsOverride` as DevTools sends it by default: every inset 0 (probe P9). */
export const SAFE_AREA_PARAMS = Object.freeze({ insets: Object.freeze({}) })

/** `Network.enable` with every body buffer at zero (ADR 0007 decision 2). */
export const NETWORK_ENABLE_PARAMS = Object.freeze({ maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 })

export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/**
 * The engine's fallback outline (ADR 0007 decision 6; issue #507): the
 * Select mode line, `--color-brand-violet-active` (#7680FF), opaque. Used
 * only where Erfana's own band cannot be placed (Wayland) or failed
 * (`pickBand.ts`). Unlike the band it has no fill: `color` stays
 * {@link NO_FILL}, which the allow-list pins.
 */
export const PICK_OUTLINE_COLOUR: Rgba = Object.freeze({ r: 118, g: 128, b: 255, a: 1 })

/** No fill: the live highlight is an outline only (Q2); `Overlay.highlightQuad`'s `color` is pinned to it. */
export const NO_FILL: Rgba = Object.freeze({ r: 0, g: 0, b: 0, a: 0 })

/** Numbers in one CDP quad: four corners, x then y. */
export const QUAD_LENGTH = 8

/**
 * The `Overlay.highlightQuad` parameters of the live pick outline: the
 * element's border-box quad in its own target's viewport, no fill, and the
 * outline colour. `outlineColor` is a parameter for a forced-colours system
 * colour; nothing passes one yet.
 */
export function pickOutlineParams(
  quad: readonly number[],
  outlineColor: Rgba = PICK_OUTLINE_COLOUR
): Readonly<{ quad: number[]; color: Rgba; outlineColor: Rgba }> {
  return Object.freeze({ quad: [...quad], color: NO_FILL, outlineColor })
}

/**
 * Select mode's persistent outlines (engine plan S5; `docs/engine/plan/04-security.md` § 4.7): the
 * `Overlay.setPersistentOutline` command of the own engine's outline patch (fix 4,
 * `series/chromium/feat_overlay_persistent_outline.patch`). The ids a caller may set or clear.
 */
export const PERSISTENT_OUTLINE_IDS: readonly string[] = Object.freeze(['hover', 'selected'])

/** An outline's line width in DIP, inclusive. The patch itself clamps to 0–256. */
export const PERSISTENT_OUTLINE_WIDTH = Object.freeze({ min: 1, max: 4 })

/** The side of the outline's three-dot badge in DIP, inclusive (the patch's default is 20). */
export const PERSISTENT_OUTLINE_BUBBLE_SIZE = Object.freeze({ min: 12, max: 32 })

/** The badge's largest offset from the node's first box, either way, in DIP (the patch clamps to ±100,000). */
export const PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX = 10_000
