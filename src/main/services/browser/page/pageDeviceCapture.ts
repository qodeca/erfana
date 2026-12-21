// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What device mode gives a pick capture (#499 plan § 1.6, § 3), and the verify
 * rule, kept out of `PageDeviceMode.ts`, which decides when they run:
 *
 * - **The capture's device**: the mechanism as a context-file device, and the
 *   page's own `devicePixelRatio` from the facts read – one of the capture
 *   reads, so never on a frozen page (ADR 0008).
 * - **The device-size screenshot**: `Page.captureScreenshot` under device mode
 *   only; the caller holds the page view out of the window meanwhile.
 * - **The verify rule**: screen size, pixel ratio (as is or ÷ zoom), user agent and touch
 *   points – never `innerWidth`, which the page's own viewport changes.
 *
 * Every read is bounded (`withTimeout`) and never rejects.
 */
import type { CaptureDevice } from '../../../../shared/browser/contextFile'
import { DEVICE_PROFILES, type DeviceProfile } from '../../../../shared/browser/deviceProfiles'
import { deviceRecord, matchedPreset, pixelRatioShowsDevice, widthPreset, type WidthPresetId, type WidthPresetRecord } from '../../../../shared/browser/widthPresets'
import { TimeoutError, withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import type { DeviceEmulationPort, DeviceFacts } from '../cdp/cdpDeviceEmulation'
import type { DeviceMechanism } from './deviceModeState'

/** How long the device-size screenshot may take before the capture keeps the view-size image (#499 plan § 3). */
export const DEVICE_SCREENSHOT_TIMEOUT_MS = 3000

/** What a capture read needs of the device mode now. */
export interface DeviceCaptureContext {
  readonly port: DeviceEmulationPort | null
  readonly mechanism: DeviceMechanism
  readonly profile: DeviceProfile | null
  readonly frozen: boolean
  readonly dormant: boolean
  /** The applied preset, and the page's zoom factor and panel width for its record (025-FR-013). */
  readonly preset: WidthPresetId
  readonly zoomFactor: number
  readonly panelWidth: number
  /** `false` when the tab never emulates touch (the `<webview>` engine, plan A5): the device line says so. */
  readonly touchEmulation?: boolean
  /** The e2e fault seam: `work`, or a promise that never settles. */
  faulted<T>(work: Promise<T>): Promise<T>
}

/** The e2e `screenshotTimeout` fault: `work` handled, and a promise that never settles in its place. */
export function neverSettles<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined)
  return new Promise<T>(() => undefined)
}

export interface CaptureDeviceFacts {
  readonly device: CaptureDevice
  /** The page's own `devicePixelRatio`; `null` without a session, on a failed or timed-out read, or while frozen. */
  readonly pageDevicePixelRatio: number | null
  /** The preset record, decided from the facts read (025-FR-013): `none` when DevTools overrides the device. */
  readonly record: WidthPresetRecord
  /**
   * Under device mode, whether the facts read did not show the profile – DevTools' own device mode, or
   * values lost – so the preset is set again once the pick ends (#499 plan § 1.5). False when not read.
   */
  readonly mismatch: boolean
}

/** The context-file device of `mechanism` at `profile`; `touch` false: the page has no touch emulation. */
export function captureDeviceOf(mechanism: DeviceMechanism, profile: DeviceProfile | null, touch = true): CaptureDevice {
  if (mechanism === 'desktop-fit') return { kind: 'widthOnly' }
  if (mechanism !== 'device' || profile === null) return { kind: 'desktop' }
  return {
    kind: 'device',
    name: profile.deviceName,
    orientation: profile.orientation,
    width: profile.width,
    height: profile.height,
    pixelRatio: profile.deviceScaleFactor,
    ...(touch ? {} : { touch: false as const })
  }
}

/**
 * The capture's device, the page's own pixel ratio and the preset record, from one facts read within
 * `timeoutMs` – before any freeze (ADR 0008). A DevTools device that differs from the preset's records `none`
 * and the device `devTools`; one identical to it records the preset; the same device turned (DevTools' rotate)
 * records the partner preset and its device, with `mismatch` set so the applied profile is set again after the
 * pick (#499 addition, D6). Never rejects.
 */
export async function readCaptureDevice(ctx: DeviceCaptureContext, timeoutMs: number): Promise<CaptureDeviceFacts> {
  const device = captureDeviceOf(ctx.mechanism, ctx.profile, ctx.touchEmulation !== false)
  const unread: CaptureDeviceFacts = { device, pageDevicePixelRatio: null, record: deviceRecord(ctx.preset, null, recordPage(ctx)), mismatch: false }
  const port = ctx.port
  if (port === null || !port.attached || ctx.frozen) return unread
  let facts: DeviceFacts | null
  try {
    facts = await withTimeout(ctx.faulted(port.readFacts()), timeoutMs, 'device facts')
  } catch (error) {
    logger.debug('Browser tab capture facts not read', { error: errorName(error) })
    return unread
  }
  if (facts === null) return unread
  const record = deviceRecord(ctx.preset, facts, recordPage(ctx))
  return {
    device: record.kind === 'none' ? { kind: 'devTools' } : shownDevice(ctx, facts, device),
    pageDevicePixelRatio: facts.devicePixelRatio,
    record,
    // Touch is off while picking: its points are not compared.
    mismatch: ctx.mechanism === 'device' && ctx.profile !== null && !factsMatch(ctx.profile, facts, ctx.zoomFactor, true)
  }
}

/** The device the facts show under device mode: the applied profile's, or its rotation partner's (DevTools' rotate). */
function shownDevice(ctx: DeviceCaptureContext, facts: DeviceFacts, applied: CaptureDevice): CaptureDevice {
  if (ctx.mechanism !== 'device' || ctx.profile === null) return applied
  const matched = matchedPreset(ctx.preset, facts, ctx.zoomFactor)
  const device = matched === null || matched === ctx.preset ? null : widthPreset(matched).device
  return device === null ? applied : captureDeviceOf('device', DEVICE_PROFILES[device], ctx.touchEmulation !== false)
}

function recordPage(ctx: DeviceCaptureContext): { zoomFactor: number; panelWidth: number; widthOnly: boolean } {
  return { zoomFactor: ctx.zoomFactor, panelWidth: ctx.panelWidth, widthOnly: ctx.mechanism === 'desktop-fit' }
}

/**
 * The page at its device size and pixel ratio, as PNG bytes, under device mode only – `null` otherwise, while
 * frozen or dormant, or when the capture failed or timed out ({@link DEVICE_SCREENSHOT_TIMEOUT_MS}), so the
 * caller keeps its view-size image. `onTimeout` hears a timeout (not any other failure). Never rejects.
 */
export async function takeDeviceScreenshot(ctx: DeviceCaptureContext, onTimeout?: () => void): Promise<Uint8Array | null> {
  const port = ctx.port
  if (port === null || !port.attached || ctx.mechanism !== 'device' || ctx.frozen || ctx.dormant) return null
  try {
    return await withTimeout(ctx.faulted(port.captureScreenshot()), DEVICE_SCREENSHOT_TIMEOUT_MS, 'device screenshot')
  } catch (error) {
    logger.warn('Browser tab device screenshot not taken; the capture keeps the view-size image', { error: errorName(error) })
    if (error instanceof TimeoutError) onTimeout?.()
    return null
  }
}

/**
 * A tab's device-size screenshots. On Linux (xvfb) `Page.captureScreenshot` never answers under device mode, a
 * documented limit (owner decision 2026-12-13): after the first timeout the tab's later captures keep the
 * view-size image at once, so the {@link DEVICE_SCREENSHOT_TIMEOUT_MS} wait is paid once per tab.
 */
export class DeviceScreenshots {
  private givenUp = false

  /** `platform`: the host's (`process.platform`); only Linux gives the screenshot up. */
  constructor(private readonly platform: NodeJS.Platform) {}

  /** {@link takeDeviceScreenshot}, or `null` at once once given up. Never rejects. */
  take(ctx: DeviceCaptureContext): Promise<Uint8Array | null> {
    if (this.givenUp) return Promise.resolve(null)
    return takeDeviceScreenshot(ctx, this.platform === 'linux' ? () => this.giveUp() : undefined)
  }

  private giveUp(): void {
    if (this.givenUp) return
    this.givenUp = true
    logger.info('Browser tab device screenshot timed out; later captures of this tab keep the view-size image')
  }
}

/** Whether `facts` show `profile` at page zoom `zoom`; touch points are not compared while pick mode suspends touch. */
export function factsMatch(profile: DeviceProfile, facts: DeviceFacts | null, zoom: number, touchSuspended: boolean): boolean {
  if (facts === null) return false
  return (
    facts.screenWidth === profile.width &&
    facts.screenHeight === profile.height &&
    pixelRatioShowsDevice(facts.devicePixelRatio, zoom, profile.deviceScaleFactor) &&
    facts.userAgent === profile.userAgent &&
    (touchSuspended || facts.maxTouchPoints === profile.maxTouchPoints)
  )
}

/** An error's name for the log – never its message, which may carry page facts. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error
}
