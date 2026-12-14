// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The send layer of a tab's device mode (#499 plan § 1.4, § 1.7): every
 * device value `PageDeviceMode` sends, bounded by {@link DEVICE_COMMAND_TIMEOUT_MS},
 * in Chrome's order, with the scale bookkeeping (sent, answered, throttled).
 * `PageDeviceMode` decides what to send and when (its reducer,
 * `deviceModeState.ts`); this module only sends it and reports timeouts back.
 *
 * - A timeout is reported through {@link DeviceSendsHost.timedOut} with
 *   whether it counts (after a commit, while the hang probe runs and reports
 *   no hang, not frozen); every other failure is logged.
 * - A rotation in place ({@link DeviceModeSends.rotate}, #499 addition) is
 *   counted as `apply`; a counted timeout's resend is the full `sendAll`, a
 *   superset of the rotation's sends.
 * - Touch and the identity before a preset reload ({@link DeviceModeSends.touch},
 *   {@link DeviceModeSends.identity}) are bounded but uncounted: the reload
 *   waits for them, at most {@link DEVICE_COMMAND_TIMEOUT_MS}.
 * - {@link DeviceModeSends.settled} is the last apply, rotation or re-assert: a verify
 *   reads the facts only after it, so it never reads a cleared document.
 * - The e2e `timeout` fault makes every later send never settle.
 */
import type { TimerHandle } from '../../../../shared/clock'
import type { Clock } from '../../../../shared/clock'
import type { DeviceProfile } from '../../../../shared/browser/deviceProfiles'
import { TimeoutError, withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import type { DeviceEmulationPort } from '../cdp/cdpDeviceEmulation'
import type { IdentityId } from '../site/browserUserAgent'
import type { DeviceOperation, DeviceModeState, FallbackReason } from './deviceModeState'
import { errorName } from './pageDeviceCapture'

/** How long one device operation may take before it counts as timed out (#499 plan § 1.4). */
export const DEVICE_COMMAND_TIMEOUT_MS = 1500
/** The scale goes out at most once per this, with a trailing exact value. */
export const SCALE_THROTTLE_MS = 50

/** What the send layer reads of its owner (`PageDeviceMode`). */
export interface DeviceSendsHost {
  readonly clock: Pick<Clock, 'now' | 'setTimeout' | 'clearTimeout'>
  port(): DeviceEmulationPort | null
  state(): DeviceModeState
  /** The profile of the applied preset; `null` at Full width. */
  profile(): DeviceProfile | null
  /** Under device mode (not Full width, not width only). */
  isDevice(): boolean
  /** One of Erfana's own pages, or its load-error or crashed page. */
  dormant(): boolean
  touchSuspended(): boolean
  /** Whether a document committed (timeouts before one are expected, probe 1). */
  hasDocument(): boolean
  timedOut(operation: DeviceOperation, generation: number, counted: boolean): void
  /** The scale the page answered changed: the toolbar's state changed. */
  answered(): void
  isDisposed(): boolean
}

export class DeviceModeSends {
  /** The scale of the frame's last device placement. */
  lastScale = 1
  private lastScaleSentAt = Number.NEGATIVE_INFINITY
  private scaleTimer: TimerHandle | undefined
  /** The scale of the last metrics sent (`null`: none, or cleared). */
  private sentScaleValue: number | null = null
  /**
   * The scale of the last metrics the page answered (`null`: none, or cleared): what the page is drawn at,
   * and what its input maps with. It trails the placed scale by the throttle and the round trip.
   */
  private answeredScaleValue: number | null = null
  /** Numbers each metrics send, so only the newest one's answer sets the answered scale. */
  private metricsSeq = 0
  private metricsSentCount = 0
  private rotationsCount = 0
  private lastRotateSentAtValue: number | null = null
  /** A scale change arrived while frozen: it goes out on unfreeze ({@link DeviceModeSends.flushScale}). */
  private scaleQueued = false
  private faultTimeout = false
  /** The last apply or re-assert, settled (it never rejects). */
  private last: Promise<void> = Promise.resolve()

  constructor(private readonly host: DeviceSendsHost) {}

  get sentScale(): number | null {
    return this.sentScaleValue
  }

  get answeredScale(): number | null {
    return this.answeredScaleValue
  }

  /** How many metrics overrides went out (the e2e snapshot). */
  get metricsSent(): number {
    return this.metricsSentCount
  }

  /** How many rotations went out in place (the e2e snapshot): only {@link DeviceModeSends.rotate} counts. */
  get rotationsInPlace(): number {
    return this.rotationsCount
  }

  /** When the last rotation's sends went out (the clock, before them), or `null`. */
  get lastRotateSentAt(): number | null {
    return this.lastRotateSentAtValue
  }

  /** Settles when the last apply or re-assert has (answered or timed out). */
  get settled(): Promise<void> {
    return this.last
  }

  /**
   * E2e builds only (`PageDeviceMode.injectFault`): every later send never settles.
   *
   * @throws Error outside an e2e build
   */
  plantTimeout(): void {
    if (!__ERFANA_TEST_HOOKS__) throw new Error('Device send faults are available in e2e builds only')
    this.faultTimeout = true
  }

  /** Every value of the mechanism, in Chrome's order, bounded; resolves when all settled or timed out. */
  sendAll(generation: number): Promise<void> {
    const port = this.host.port()
    // Not gated on dormant: a navigation start or an in-place apply leaves Erfana's page.
    if (port === null || !port.attached) return Promise.resolve()
    const profile = this.host.profile()
    const sends =
      profile === null
        ? [port.resetPageScale(), this.clearSentMetrics(port), port.setTouch(false), port.setSafeArea(), port.setIdentity('desktop')]
        : [port.resetPageScale(), ...this.profileSends(port, profile), port.setTouch(!this.host.touchSuspended()), port.setSafeArea()]
    this.lastScaleSentAt = this.host.clock.now()
    return this.remember(this.bounded('apply', generation, Promise.all(sends)))
  }

  /**
   * A rotation in place (#499 addition, plan-landscape § 2.5), after the owner placed the view at the new
   * profile: its pinned metrics at the placed scale – one metrics command, so the page sees one change – then
   * the page-scale reset (after the metrics: before them a double-tapped page keeps its scale, probe PL-1),
   * and the same identity again, as Chrome's rotate. Touch and the safe area are not re-sent. The profile is
   * read once and both come from it ({@link DeviceModeSends.profileSends}). Bounded and counted as `apply`; nothing
   * is sent without an attached port, on a dormant tab or while frozen.
   */
  rotate(generation: number): Promise<void> {
    const port = this.host.port()
    const profile = this.host.profile()
    if (port === null || !port.attached || profile === null || this.host.dormant() || this.host.state().frozen) return Promise.resolve()
    const now = this.host.clock.now()
    this.rotationsCount += 1
    this.lastRotateSentAtValue = now
    this.lastScaleSentAt = now
    const sends = this.profileSends(port, profile, { metrics: (send) => send().then(() => port.resetPageScale()) })
    return this.remember(this.bounded('apply', generation, Promise.all(sends)))
  }

  /**
   * What a preset reload waits for (§ 1.8, 025-FR-012): touch at `touch` and the identity `identity`, each only
   * when given ({@link DeviceModeSends.touch}, {@link DeviceModeSends.identity}). Settles once every one sent
   * answered or timed out, never rejects; `null` when there is nothing to wait for.
   *
   * Sent at the reload's navigation start instead, both would reach the page's renderer over the DevTools
   * channel, which is not ordered with the new document's commit: touch could land after the document read
   * `ontouchstart`, and the identity after the parser's first subresource requests left with the old one.
   */
  beforeReload(touch: boolean | undefined, identity: IdentityId | undefined): Promise<void> | null {
    const sent = [touch === undefined ? null : this.touch(touch), identity === undefined ? null : this.identity(identity)]
    const waits = sent.filter((wait): wait is Promise<void> => wait !== null)
    return waits.length === 0 ? null : Promise.all(waits).then(() => undefined)
  }

  /**
   * Touch emulation on or off now (pick mode's suspension wins), before a preset reload (§ 1.8), bounded: settles
   * once it answered or timed out ({@link DEVICE_COMMAND_TIMEOUT_MS}), and never rejects. `null` – nothing to wait
   * for – without an attached port, or when the hang probe reports the page hung: the touch still goes out, but
   * the reload must not wait on it.
   */
  touch(on: boolean): Promise<void> | null {
    return this.boundedNow((port) => port.setTouch(on && !this.host.touchSuspended()), 'device touch', (error) =>
      logger.debug('Browser tab device touch not sent', { on, error })
    )
  }

  /**
   * The identity `id` on every target now, before a preset reload (025-FR-012: "sets the new identity, then
   * reloads"), or when a joined choice or Stay changes it; bounded as {@link DeviceModeSends.touch} and with its `null`.
   */
  identity(id: IdentityId): Promise<void> | null {
    return this.boundedNow((port) => port.setIdentity(id), 'device identity', (error) =>
      logger.debug('Browser tab device identity not sent', { id, error })
    )
  }

  /** `operation` again after a counted timeout; an `apply` – a rotation's too – sends every value. */
  resend(operation: DeviceOperation, generation: number): void {
    if (operation === 'apply') void this.sendAll(generation)
    else if (operation === 'scale') this.sendScale(generation)
    else void this.reassert(generation)
  }

  /** Clear, set the metrics (identical ones are a no-op, P4), reset the scale after them when asked (before, the old layout clamps it), touch, identity. */
  reassert(generation: number, resetScale = false): Promise<void> {
    const port = this.host.port()
    const profile = this.host.profile()
    const state = this.host.state()
    if (port === null || !port.attached || profile === null || this.host.dormant() || state.frozen) return Promise.resolve()
    const sends = this.profileSends(port, profile, {
      metrics: (send) =>
        port
          .clearMetrics()
          .then(send)
          .then(() => (resetScale ? port.resetPageScale() : undefined)),
      beforeIdentity: () => [port.setTouch(!this.host.touchSuspended())]
    })
    return this.remember(this.bounded('reassert', generation, Promise.all(sends)))
  }

  /**
   * The frame's device scale changed (the reducer already raised the scale generation): send it, throttled to
   * one per {@link SCALE_THROTTLE_MS} with a trailing exact value; while frozen it is queued for the unfreeze,
   * while DevTools is open it waits for the re-assert on close.
   */
  scaleChanged(): void {
    const state = this.host.state()
    this.scaleQueued = state.frozen
    if (state.frozen || state.devToolsOpen || this.scaleTimer !== undefined) return
    const wait = this.lastScaleSentAt + SCALE_THROTTLE_MS - this.host.clock.now()
    if (wait <= 0) return this.sendScale(state.scaleGeneration)
    this.scaleTimer = this.host.clock.setTimeout(() => {
      this.scaleTimer = undefined
      if (this.host.state().frozen) this.scaleQueued = true
      else this.sendScale(this.host.state().scaleGeneration)
    }, wait)
  }

  /** The page unfroze: the scale queued meanwhile goes out. */
  flushScale(): void {
    if (this.scaleQueued) this.scaleChanged()
  }

  /**
   * The scale alone; nothing while frozen (queued by the owner) or while DevTools is open (its close
   * re-asserts the metrics at the scale then in force).
   */
  sendScale(scaleGeneration: number): void {
    const port = this.host.port()
    const profile = this.host.profile()
    const state = this.host.state()
    if (port === null || !port.attached || profile === null || !this.host.isDevice() || this.host.dormant()) return
    if (state.frozen || state.devToolsOpen) return
    this.lastScaleSentAt = this.host.clock.now()
    void this.bounded('scale', scaleGeneration, this.sendMetrics(port, profile))
  }

  /** The switch to width only (§ 1.4): the device values cleared best effort, uncounted, before the width-only fit. */
  clearForWidthOnly(reason: FallbackReason): void {
    logger.info('Browser tab device mode fell back to width only', { reason })
    const port = this.host.port()
    if (port === null || !port.attached) return
    for (const send of [() => this.clearSentMetrics(port), () => port.setTouch(false), () => port.setIdentity('desktop')]) {
      withTimeout(send(), DEVICE_COMMAND_TIMEOUT_MS, 'device clear').catch((error: unknown) =>
        logger.debug('Browser tab device clear failed', { error: errorName(error) })
      )
    }
  }

  /** `work`, or – under the e2e `timeout` fault – a fresh promise that never settles. */
  faulted<T>(work: Promise<T>): Promise<T> {
    if (!this.faultTimeout) return work
    work.catch(() => undefined)
    return new Promise<T>(() => undefined)
  }

  dispose(): void {
    this.host.clock.clearTimeout(this.scaleTimer)
    this.scaleTimer = undefined
  }

  /**
   * One send that a preset reload may wait for: bounded, logged through `notSent` (with the error's name) on failure,
   * never rejects. `null` without an attached port, or when the hang probe reports the page hung (sent all the same).
   */
  private boundedNow(send: (port: DeviceEmulationPort) => Promise<void>, label: string, notSent: (error: string) => void): Promise<void> | null {
    const port = this.host.port()
    if (port === null || !port.attached) return null
    const sent = withTimeout(this.faulted(send(port)), DEVICE_COMMAND_TIMEOUT_MS, label).then(
      () => undefined,
      (error: unknown) => notSent(errorName(error))
    )
    return port.probe.isHung ? null : sent
  }

  private remember(sent: Promise<void>): Promise<void> {
    this.last = sent
    return sent
  }

  private clearSentMetrics(port: DeviceEmulationPort): Promise<void> {
    this.sentScaleValue = null
    return this.tracked(port.clearMetrics(), null)
  }

  /**
   * The metrics and the identity of one profile object, in send order (SEC-L1): both come from `profile`, so
   * no send can pair one profile's metrics with another's identity. `metrics` wraps the metrics send in the
   * caller's chain (a clear before it, a reset after); `beforeIdentity` are the sends that go out between the
   * start of that chain and the identity.
   */
  private profileSends(
    port: DeviceEmulationPort,
    profile: DeviceProfile,
    order: { metrics?: (send: () => Promise<void>) => Promise<unknown>; beforeIdentity?: () => Promise<unknown>[] } = {}
  ): Promise<unknown>[] {
    const send = (): Promise<void> => this.sendMetrics(port, profile)
    const metrics = order.metrics === undefined ? send() : order.metrics(send)
    const between = order.beforeIdentity?.() ?? []
    return [metrics, ...between, port.setIdentity(profile.identity)]
  }

  private sendMetrics(port: DeviceEmulationPort, profile: DeviceProfile): Promise<void> {
    const scale = this.lastScale
    this.sentScaleValue = scale
    this.metricsSentCount += 1
    return this.tracked(port.setMetrics(profile.id, scale), scale)
  }

  /** `sent`, recording `scale` as the drawn one once it is answered – unless a newer metrics send went out meanwhile. */
  private tracked(sent: Promise<void>, scale: number | null): Promise<void> {
    this.metricsSeq += 1
    const seq = this.metricsSeq
    return sent.then(() => {
      if (seq !== this.metricsSeq || this.host.isDisposed() || this.answeredScaleValue === scale) return
      this.answeredScaleValue = scale
      this.host.answered()
    })
  }

  /** `work` within {@link DEVICE_COMMAND_TIMEOUT_MS}; a timeout is reported to the owner, every other failure logged. Never rejects. */
  private async bounded(operation: DeviceOperation, generation: number, work: Promise<unknown>): Promise<void> {
    try {
      await withTimeout(this.faulted(work), DEVICE_COMMAND_TIMEOUT_MS, `device ${operation}`)
    } catch (error) {
      if (error instanceof TimeoutError) this.host.timedOut(operation, generation, this.counted())
      else logger.debug('Browser tab device send failed', { operation, error: errorName(error) })
    }
  }

  /** A timeout counts only after a commit, while the hang probe runs (no dialog, not frozen) and reports no hang. */
  private counted(): boolean {
    const probe = this.host.port()?.probe
    return this.host.hasDocument() && probe !== undefined && probe.isRunning && !probe.isHung && !this.host.state().frozen
  }
}
