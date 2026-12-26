// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The device-emulation port of a tab's CDP session (#499 plan § 1.3, § 1.4,
 * § 1.6; ADR 0007 amendment): named operations only, each one a fixed
 * command with pinned parameters (`cdpPinned.ts`), every send checked by the
 * allow-list in `BrowserCdpSession.send`. `PageDeviceMode` is its one user.
 *
 * - Metrics, the page-scale reset, the safe area and the facts read go to
 *   the top target only, as in Chrome's `DeviceModeModel`.
 * - Touch and mouse-to-touch go to every frame target; a frame that attaches
 *   later gets them through the session's start payload.
 * - The identity goes to every target (`BrowserCdpSession.setIdentity`).
 *
 * Nothing here waits without a limit itself: `PageDeviceMode` bounds every
 * operation (`withTimeout`). A send refused before it leaves, or sent to a
 * detached session, rejects.
 */
import type { DeviceProfileId } from '../../../../shared/browser/deviceProfiles'
import type { IdentityId } from '../site/browserUserAgent'
import type { BrowserCdpSession, StartPayloadProvider } from './BrowserCdpSession'
import {
  deviceFactsEvaluateParams,
  deviceMetricsParams,
  DEVICE_SCREENSHOT_PARAMS,
  EMIT_OFF,
  EMIT_ON,
  ISOLATED_WORLD_NAME,
  SAFE_AREA_PARAMS,
  TOUCH_OFF,
  TOUCH_ON
} from './cdpPinned'
import { isFrameTarget, TARGET_CLOSED_REASON, TOP_TARGET } from './cdpTargetLogs'
import { isRecord } from './cdpTypes'

/** The longest base64 PNG the device screenshot accepts: 64 MiB, the still image's own cap (#499 plan § 3). */
export const DEVICE_SCREENSHOT_MAX_BASE64_CHARS = 64 * 1024 * 1024

/** The longest user agent the facts read accepts (#499 plan § 1.6). */
export const DEVICE_FACTS_MAX_UA_CHARS = 512

/** What the page reports about its device (`DEVICE_FACTS_EXPRESSION`, in that order). */
export interface DeviceFacts {
  readonly screenWidth: number
  readonly screenHeight: number
  readonly devicePixelRatio: number
  readonly userAgent: string
  readonly maxTouchPoints: number
  readonly innerWidth: number
  readonly innerHeight: number
}

/** The hang probe's state, for whether a timeout counts (#499 plan § 1.4). */
export interface DeviceProbeState {
  readonly isRunning: boolean
  readonly isHung: boolean
}

/** What `PageDeviceMode` may ask of the session. */
export interface DeviceEmulationPort {
  readonly attached: boolean
  readonly probe: DeviceProbeState
  resetPageScale(): Promise<void>
  setMetrics(profile: DeviceProfileId, scale: number): Promise<void>
  clearMetrics(): Promise<void>
  setSafeArea(): Promise<void>
  setIdentity(id: IdentityId): Promise<void>
  /** Touch emulation and mouse-to-touch, on or off, on every frame target. */
  setTouch(on: boolean): Promise<void>
  /** The device facts of the top document, read in Erfana's isolated world; `null` for an answer of the wrong shape. */
  readFacts(): Promise<DeviceFacts | null>
  /**
   * The page at its device size and pixel ratio as PNG bytes (`Page.captureScreenshot`, top target); `null`
   * for an answer of the wrong shape or over {@link DEVICE_SCREENSHOT_MAX_BASE64_CHARS}. Call only while the
   * page view is out of the window and the page is not frozen.
   */
  captureScreenshot(): Promise<Uint8Array | null>
  setStartPayload(provider: StartPayloadProvider): void
  /**
   * The debugger detached without Erfana asking; returns the unsubscribe. `targetClosed`: the page is
   * going away, although its `webContents` does not say `isDestroyed()` yet – call nothing on it now.
   */
  onDetached(listener: (targetClosed: boolean) => void): () => void
  /** E2e builds only: detach the debugger as if from outside (fault `detach`). */
  detachForTest(): void
}

const done = (): undefined => undefined

/** `value` as device facts, or `null` when it is not exactly 7 values of the right kinds. */
export function parseDeviceFacts(value: unknown): DeviceFacts | null {
  if (!Array.isArray(value) || value.length !== 7) return null
  const [sw, sh, dpr, ua, mtp, iw, ih] = value as unknown[]
  const numbers = [sw, sh, dpr, mtp, iw, ih]
  if (!numbers.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  if (typeof ua !== 'string' || ua.length > DEVICE_FACTS_MAX_UA_CHARS) return null
  return {
    screenWidth: sw as number,
    screenHeight: sh as number,
    devicePixelRatio: dpr as number,
    userAgent: ua,
    maxTouchPoints: mtp as number,
    innerWidth: iw as number,
    innerHeight: ih as number
  }
}

/** The device-emulation port over `session` (a tab-kind session; a popup's refuses every command). */
export function deviceEmulationPort(session: BrowserCdpSession): DeviceEmulationPort {
  const send = (method: string, params?: unknown, sessionKey: string = TOP_TARGET): Promise<unknown> => {
    try {
      return session.send(method, params, sessionKey)
    } catch (error) {
      return Promise.reject(error)
    }
  }
  /** A new Erfana isolated world in the top document (one serves every read of that document; the session records it). */
  const createWorld = async (frameId: string): Promise<number | null> => {
    const world = await send('Page.createIsolatedWorld', { frameId, worldName: ISOLATED_WORLD_NAME, grantUniveralAccess: false })
    const contextId = isRecord(world) ? world.executionContextId : undefined
    return typeof contextId === 'number' && Number.isSafeInteger(contextId) ? contextId : null
  }
  const frames = (): string[] => session.attachedTargets().filter(isFrameTarget).map((t) => t.sessionKey)
  const onFrames = (method: string, params: unknown): Promise<void> =>
    Promise.all(
      frames().map((key) => {
        const sent = send(method, params, key)
        // A child that went away meanwhile does not fail the operation.
        return key === TOP_TARGET ? sent : sent.catch(done)
      })
    ).then(done)
  return {
    get attached() {
      return session.attached
    },
    get probe() {
      return session.hangProbe
    },
    resetPageScale: () => send('Emulation.resetPageScaleFactor').then(done),
    setMetrics: (profile, scale) => send('Emulation.setDeviceMetricsOverride', deviceMetricsParams(profile, scale)).then(done),
    clearMetrics: () => send('Emulation.clearDeviceMetricsOverride').then(done),
    setSafeArea: () => send('Emulation.setSafeAreaInsetsOverride', SAFE_AREA_PARAMS).then(done),
    setIdentity: (id) => {
      try {
        return session.setIdentity(id)
      } catch (error) {
        return Promise.reject(error)
      }
    },
    setTouch: async (on) => {
      await Promise.all([
        onFrames('Emulation.setTouchEmulationEnabled', on ? TOUCH_ON : TOUCH_OFF),
        onFrames('Emulation.setEmitTouchEventsForMouse', on ? EMIT_ON : EMIT_OFF)
      ])
    },
    readFacts: async () => {
      const tree = await send('Page.getFrameTree')
      const frameId = isRecord(tree) && isRecord(tree.frameTree) && isRecord(tree.frameTree.frame) ? tree.frameTree.frame.id : undefined
      if (typeof frameId !== 'string' || frameId === '') return null
      const contextId = session.worlds.latestIn(frameId) ?? (await createWorld(frameId))
      if (contextId === null) return null
      const answer = await send('Runtime.evaluate', deviceFactsEvaluateParams(contextId))
      const result = isRecord(answer) ? answer.result : undefined
      return parseDeviceFacts(isRecord(result) ? result.value : undefined)
    },
    captureScreenshot: async () => {
      const answer = await send('Page.captureScreenshot', DEVICE_SCREENSHOT_PARAMS)
      const data = isRecord(answer) ? answer.data : undefined
      if (typeof data !== 'string' || data.length === 0 || data.length > DEVICE_SCREENSHOT_MAX_BASE64_CHARS) return null
      const bytes = Buffer.from(data, 'base64')
      return bytes.length === 0 ? null : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length)
    },
    setStartPayload: (provider) => session.setStartPayload(provider),
    onDetached: (listener) => session.on('detached', ({ reason }) => listener(reason === TARGET_CLOSED_REASON)),
    detachForTest: () => session.detachForTest()
  }
}
