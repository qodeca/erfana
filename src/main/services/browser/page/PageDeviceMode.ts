// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one owner of a tab's device mode (#499 plan § 1.1–§ 1.8; 025-FR-012):
 * the only code that sends page metrics, identity changes after start,
 * touch, or the width-only fallback. Its decisions are the pure reducer
 * `deviceModeState.ts`; this class turns the reducer's effects into sends
 * through the tab session's device port (`cdp/cdpDeviceEmulation.ts`), the
 * frame's page mode (`TabViewFrame.setMode`), the preset reload
 * (`BrowserTab.reloadForPreset`) and the per-site zoom reset.
 *
 * - **Bounded sends** (`deviceModeSends.ts`). Every operation goes through
 *   `withTimeout` ({@link DEVICE_COMMAND_TIMEOUT_MS}). A timeout counts only
 *   after a commit, while the hang probe runs and reports no hang (so no
 *   dialog), and while the page is not frozen; one counted timeout re-sends,
 *   a second falls back to width only. An answer of an older generation is dropped.
 * - **Scale.** Each placement's device scale is sent at most once per
 *   {@link SCALE_THROTTLE_MS}, with a trailing exact value; while frozen
 *   (025-FR-028) it is queued and sent on unfreeze; while DevTools is open
 *   it waits for the re-assert on close.
 * - **Verify** after each commit, an in-place apply and DevTools closing: the
 *   device facts read in Erfana's isolated world once the apply or re-assert
 *   before it settled, compared with the profile (screen size, pixel ratio ÷
 *   zoom, user agent, touch points) – never `innerWidth`, which the page's
 *   own viewport changes. Never while the page is frozen.
 * - **DevTools closing** re-applies with `clearDeviceMetricsOverride` first:
 *   identical metrics sent again are a no-op (probe P4).
 * - **Dormant** while the tab shows one of Erfana's own pages: a choice is
 *   applied at once and sent at the next navigation start.
 * - **Touch and identity before the preset reload** (§ 1.8, 025-FR-012): a choice
 *   that changes either sends it, bounded, and reloads once answered, as DevTools does.
 * - **Linux device screenshots**: given up per tab after the first timeout
 *   (`DeviceScreenshots`, owner decision 2026-12-13).
 * - **First document** (probe P1): on an empty tab the first page's parser
 *   preloads carry the session's user agent even when the identity went
 *   first, so `BrowserTab` commits `about:blank`, awaits
 *   {@link PageDeviceMode.primeFirstDocument}, then loads the page.
 */
import type { TimerHandle } from '../../../../shared/clock'
import { DEVICE_PROFILES, type DeviceProfile } from '../../../../shared/browser/deviceProfiles'
import { widthPreset, type WidthPresetId } from '../../../../shared/browser/widthPresets'
import { withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import type { DeviceEmulationPort, DeviceFacts } from '../cdp/cdpDeviceEmulation'
import { disableWidthFit, enableWidthFit } from './pageFitEmulation'
import type { DeviceModeFault, DeviceModeSnapshot, DevicePageLink, PageDeviceModeDeps } from './pageDeviceModeTypes'
import { DeviceScreenshots, errorName, factsMatch, neverSettles, readCaptureDevice, type CaptureDeviceFacts, type DeviceCaptureContext } from './pageDeviceCapture'
import { DEVICE_COMMAND_TIMEOUT_MS, DeviceModeSends } from './deviceModeSends'
export { DEVICE_SCREENSHOT_TIMEOUT_MS } from './pageDeviceCapture'
import type { PageMode, PlacementFit } from './widthPresetLayout'
import { chosenPreset, deviceNoteOf, INITIAL_DEVICE_MODE_STATE, mechanismOf, reduceDeviceMode } from './deviceModeState'
import type { DeviceMechanism, DeviceModeEffect, DeviceModeEvent, DeviceModeState } from './deviceModeState'

export { DEVICE_COMMAND_TIMEOUT_MS, SCALE_THROTTLE_MS } from './deviceModeSends'
/** How long a preset reload may take to start before the preset applies in place (a POST result). */
export const RELOAD_START_TIMEOUT_MS = 1000

export type { DeviceModeContents, DeviceModeFault, DeviceModeSnapshot, DevicePageLink, PageDeviceModeDeps, PresetReloadOutcome } from './pageDeviceModeTypes'

export class PageDeviceMode {
  private state: DeviceModeState = INITIAL_DEVICE_MODE_STATE
  private port: DeviceEmulationPort | null = null
  private page: DevicePageLink | null = null
  private startTimer: TimerHandle | undefined
  private detachTimer: TimerHandle | undefined
  /** What abandons the preset reload in flight when it never starts (`BrowserTab.reloadForPreset`'s answer). */
  private abandonReload: (() => void) | null = null
  /**
   * The sends (`deviceModeSends.ts`). Its answered scale is what the page is drawn at and what its input maps
   * with: it trails the placed scale by the throttle and the round trip, so coordinates and the state's
   * `fitScale` follow it, never the placement.
   */
  private readonly sends: DeviceModeSends
  private placing = false
  /**
   * Numbers each apply that places the view once its values answered: only the newest one places, so an
   * older preset's answers landing late never place the view at a newer preset before its values answered.
   * Not the generation – a counted timeout's re-send or a navigation start raises it without placing again.
   */
  private placeSeq = 0
  private touchSuspended = false
  /** The last capture's facts did not show the profile: set it again once the pick ends (#499 plan § 1.5). */
  private captureMismatch = false
  private offDetached: (() => void) | null = null
  private disposed = false
  /** The page showed one of Erfana's own pages, or its error page, at the last check. */
  private wasDormant = false
  /** When DevTools last closed, and when the re-assert after it settled (the e2e snapshot). */
  private devToolsClosedAt: number | null = null
  private reassertedAt: number | null = null
  /** The e2e `screenshotTimeout` fault: the device-size screenshot never settles. */
  private screenshotHangs = false
  /** The tab's device-size screenshots (on Linux given up after the first timeout). */
  private readonly screenshots: DeviceScreenshots
  /** The last verify that answered, of any generation (the e2e settle point). */
  private lastVerify: DeviceModeSnapshot['lastVerify'] = null

  constructor(private readonly deps: PageDeviceModeDeps) {
    this.screenshots = new DeviceScreenshots(deps.platform ?? process.platform)
    this.sends = new DeviceModeSends({
      clock: deps.clock,
      port: () => this.port,
      state: () => this.state,
      profile: () => this.profile(),
      isDevice: () => this.mechanism === 'device',
      dormant: () => this.dormant(),
      touchSuspended: () => this.touchSuspended,
      hasDocument: () => deps.hasDocument(),
      timedOut: (operation, generation, counted) => this.dispatch({ type: 'timeout', operation, generation, counted }),
      answered: () => deps.stateChanged(),
      isDisposed: () => this.disposed
    })
  }

  /** What the toolbar shows (025-FR-012). */
  get chosen(): WidthPresetId {
    return chosenPreset(this.state)
  }

  /** What the page has, or gets at its next document. */
  get applied(): WidthPresetId {
    return this.state.applied
  }

  get mechanism(): DeviceMechanism {
    return mechanismOf(this.state)
  }

  /** A preset reload is in flight (before its navigation start). */
  get reloading(): boolean {
    return this.state.reload !== null
  }

  /** The toolbar note "Width only" (`state.deviceNote`). */
  get deviceNote(): 'widthOnly' | undefined {
    return deviceNoteOf(this.state)
  }

  /** View DIP per page CSS px before the zoom, as drawn now: the answered device scale, the width-only shrink, or 1. */
  get drawnScale(): number {
    const mechanism = this.mechanism
    if (mechanism === 'device') return this.sends.answeredScale ?? 1
    if (mechanism === 'desktop-fit') return this.deps.frame.currentFit?.kind === 'width' ? this.deps.frame.currentFit.scale : 1
    return 1
  }

  /** View DIP per page CSS px, as drawn now: the site's zoom times {@link drawnScale} – what page coordinates map with. */
  viewPerCssPx(): number {
    return this.zoom() * this.drawnScale
  }

  /** The tab session's device port, once; `null` when the tab has no session (width only at Phone and Tablet). */
  connectCdp(port: DeviceEmulationPort | null): void {
    if (port === null) {
      this.dispatch({ type: 'detached', reason: 'noSession' })
      return
    }
    this.port = port
    port.setStartPayload(() => ({ touch: this.mechanism === 'device' && !this.touchSuspended }))
    this.offDetached = port.onDetached((targetClosed) => {
      const fallBack = (): void => this.dispatch({ type: 'detached', reason: 'detached' })
      // A closing page is half torn down: the fit's native call would crash the app. Next turn it says destroyed.
      if (targetClosed) this.detachTimer = this.deps.clock.setTimeout(fallBack, 0)
      else fallBack()
    })
  }

  /** The page features' side, once they attach. */
  connectPage(page: DevicePageLink): void {
    this.page = page
  }

  /** A width preset from the toolbar or More (025-FR-012, #499 plan § 1.8). */
  choose(preset: WidthPresetId): void {
    this.dispatch({ type: 'choose', preset, dormant: this.dormant() })
  }

  /** A main-frame, cross-document navigation started (`did-start-navigation`). */
  navigationStarted(): void {
    this.dispatch({ type: 'navigationStart', attached: this.port?.attached === true })
  }

  /** A main-frame document committed (`did-navigate`). */
  committed(): void {
    this.dispatch({ type: 'committed' })
  }

  devToolsChanged(open: boolean): void {
    if (!open) this.devToolsClosedAt = this.deps.clock.now()
    this.dispatch({ type: 'devTools', open })
  }

  /**
   * The tab may have started showing one of Erfana's own pages (the certificate page) or its load-error or
   * crashed page: the counted timeouts and mismatches of the site's page start over (`dormant`).
   */
  erfanaPageMayShow(): void {
    const dormant = this.dormant()
    if (dormant && !this.wasDormant) this.dispatch({ type: 'dormant' })
    this.wasDormant = dormant
  }

  /** The page froze or unfroze for a pick (025-FR-028): the scale waits meanwhile. */
  setFrozen(frozen: boolean): void {
    this.dispatch({ type: 'frozen', frozen })
  }

  /**
   * Pick mode on (true) or off: touch and mouse-to-touch go off on every frame target meanwhile, as in Chrome's
   * element picker, so moves reach the page as hover (#499 plan § 1.9); attaching frames get it through the
   * start payload. Sent under device mode only; never rejects.
   */
  async setTouchSuspended(suspended: boolean): Promise<void> {
    if (this.touchSuspended === suspended) return
    this.touchSuspended = suspended
    const port = this.port
    // While DevTools is open Erfana sends only for a preset the user chooses; the close re-asserts touch as it is then.
    if (port === null || !port.attached || this.mechanism !== 'device' || this.dormant() || this.state.devToolsOpen) return
    try {
      await withTimeout(this.sends.faulted(port.setTouch(!this.touchSuspended)), DEVICE_COMMAND_TIMEOUT_MS, 'device touch')
    } catch (error) {
      logger.debug('Browser tab device touch not sent', { suspended, error: errorName(error) })
    }
  }

  /** The capture's device and preset record, read before any freeze (`pageDeviceCapture.ts`); `panelWidth`: the view's DIP width. Never rejects. */
  async captureDevice(panelWidth: number): Promise<CaptureDeviceFacts> {
    const facts = await readCaptureDevice(this.captureContext(panelWidth), DEVICE_COMMAND_TIMEOUT_MS)
    this.captureMismatch = facts.mismatch
    return facts
  }

  /** Pick mode ended: when the capture's facts (read before any freeze) did not show the profile, set it again (§ 1.5). */
  pickEnded(): void {
    const mismatch = this.captureMismatch
    this.captureMismatch = false
    if (!mismatch || this.state.devToolsOpen || this.mechanism !== 'device') return
    this.dispatch({ type: 'reassertAfterPick' })
  }

  /** The page at its device size as PNG bytes, or `null` (`pageDeviceCapture.ts`); the caller holds the view out. Never rejects. */
  deviceScreenshot(): Promise<Uint8Array | null> {
    const ctx = this.captureContext()
    return this.screenshots.take(this.screenshotHangs ? { ...ctx, faulted: neverSettles } : ctx)
  }

  private captureContext(panelWidth = 0): DeviceCaptureContext {
    return {
      port: this.port,
      mechanism: this.mechanism,
      profile: this.profile(),
      frozen: this.state.frozen,
      dormant: this.dormant(),
      preset: this.state.applied,
      zoomFactor: this.zoom(),
      panelWidth,
      faulted: (work) => this.sends.faulted(work)
    }
  }

  private zoom(): number {
    return this.deps.contents.isDestroyed() ? 1 : this.deps.contents.getZoomFactor() || 1
  }

  /** The frame placed the page: its fit changed (`TabViewFrame` `onPlacement`). */
  placement(fit: PlacementFit | null): void {
    if (fit?.kind === 'device' && fit.scale !== this.sends.lastScale) {
      this.sends.lastScale = fit.scale
      if (!this.placing && this.mechanism === 'device') this.scaleChanged()
    }
    if (this.mechanism !== 'desktop-fit') return
    if (fit?.kind === 'width') enableWidthFit(this.deps.contents, fit)
    else disableWidthFit(this.deps.contents)
  }

  /** Whether the first load of an empty tab must commit `about:blank` first (probe P1). */
  needsBlankFirst(): boolean {
    return this.mechanism === 'device' && this.port?.attached === true && !this.deps.hasDocument() && !this.state.devToolsOpen
  }

  /** After `about:blank` committed on an empty tab: every device value, awaited and bounded. Never rejects. */
  async primeFirstDocument(): Promise<void> {
    if (this.mechanism !== 'device') return
    await this.sends.sendAll(this.state.generation)
  }

  /**
   * Plant `fault`: `timeout` makes every later device send never settle;
   * `detach` detaches the debugger so the real path runs; `screenshotTimeout`
   * makes only the device-size screenshot never settle.
   *
   * @throws Error outside an e2e build
   */
  injectFault(fault: DeviceModeFault): void {
    if (!__ERFANA_TEST_HOOKS__) throw new Error('Device faults are available in e2e builds only')
    if (fault === 'timeout') this.sends.plantTimeout()
    else if (fault === 'screenshotTimeout') this.screenshotHangs = true
    else this.port?.detachForTest()
  }

  snapshot(): DeviceModeSnapshot {
    return {
      chosen: this.chosen,
      applied: this.state.applied,
      pending: this.state.pending,
      mechanism: this.mechanism,
      deviceNote: this.deviceNote ?? null,
      fallbackReason: this.state.fallback,
      detachedForLife: this.state.detachedForLife,
      generation: this.state.generation,
      scale: this.sends.lastScale,
      sentScale: this.sends.sentScale,
      answeredScale: this.sends.answeredScale,
      devToolsOpen: this.state.devToolsOpen,
      touchSuspended: this.touchSuspended,
      captureMismatch: this.captureMismatch,
      metricsSent: this.sends.metricsSent,
      devToolsClosedAt: this.devToolsClosedAt,
      reassertedAt: this.reassertedAt,
      rotationsInPlace: this.sends.rotationsInPlace,
      lastRotateSentAt: this.sends.lastRotateSentAt,
      lastVerify: this.lastVerify
    }
  }

  /** The tab closed: timers and listeners go. */
  dispose(): void {
    this.disposed = true
    this.deps.clock.clearTimeout(this.startTimer)
    this.deps.clock.clearTimeout(this.detachTimer)
    this.sends.dispose()
    this.offDetached?.()
    this.offDetached = null
  }

  private dormant(): boolean {
    return this.deps.erfanaPage() || this.page?.showsErrorPage() === true
  }

  private profile(): DeviceProfile | null {
    const device = widthPreset(this.state.applied).device
    return device === null ? null : DEVICE_PROFILES[device]
  }

  private dispatch(event: DeviceModeEvent): void {
    if (this.disposed) return
    const next = reduceDeviceMode(this.state, event)
    this.state = next.state
    for (const effect of next.effects) this.run(effect)
  }

  private run(effect: DeviceModeEffect): void {
    switch (effect.type) {
      case 'endPick':
        // Touch is back on for the next document now, not when pick mode's own end lands after its navigation start.
        void this.setTouchSuspended(false)
        return this.page?.endPick()
      case 'reload':
        return this.reload(effect)
      case 'touch':
      case 'identity':
        return void (effect.type === 'touch' ? this.sends.touch(effect.on) : this.sends.identity(effect.id))
      case 'startTimer':
        return this.armStartTimer(effect.token)
      case 'clearTimer':
        this.deps.clock.clearTimeout(this.startTimer)
        this.startTimer = undefined
        return
      case 'abandonReload': {
        const abandon = this.abandonReload
        this.abandonReload = null
        return abandon?.()
      }
      case 'place':
        return this.place()
      case 'rotate':
        return this.rotate(effect.generation)
      case 'resetZoom':
        return this.page?.resetZoom()
      case 'sendAll': {
        const placeSeq = effect.place === true ? ++this.placeSeq : null
        return void this.sends.sendAll(effect.generation).finally(() => {
          if (placeSeq === this.placeSeq && !this.disposed) this.placeAfterValues()
        })
      }
      case 'resend':
        return this.sends.resend(effect.operation, effect.generation)
      case 'reassert':
        return void this.sends.reassert(effect.generation, effect.resetScale).then(() => {
          if (effect.resetScale) this.reassertedAt = this.deps.clock.now()
        })
      case 'switchToWidthOnly':
        return this.sends.clearForWidthOnly(effect.reason)
      case 'leaveWidthOnly':
        return disableWidthFit(this.deps.contents)
      case 'reapplyWidthOnly': {
        const fit = this.deps.frame.currentFit
        if (fit?.kind === 'width') enableWidthFit(this.deps.contents, fit)
        return
      }
      case 'verify':
        return this.verify(effect.generation)
      case 'flushScale':
        return this.sends.flushScale()
      case 'stateChanged':
        return this.deps.stateChanged()
    }
  }

  private armStartTimer(token: number): void {
    this.deps.clock.clearTimeout(this.startTimer)
    this.startTimer = this.deps.clock.setTimeout(() => {
      this.startTimer = undefined
      this.dispatch({ type: 'startTimer', token })
    }, RELOAD_START_TIMEOUT_MS)
  }

  /** The reload once a touch or identity change answered (§ 1.8, `DeviceModeSends.beforeReload`). Its timer starts with it. */
  private reload({ token, touch, identity }: Extract<DeviceModeEffect, { type: 'reload' }>): void {
    const answered = this.sends.beforeReload(touch, identity)
    if (answered === null) return this.startReload(token)
    this.run({ type: 'clearTimer' })
    void answered.then(() => {
      // A Stay, an in-place apply or a closed tab meanwhile: no reload.
      if (!this.disposed && this.state.reload?.token === token) this.startReload(token, true)
    })
  }

  private startReload(token: number, armTimer = false): void {
    if (armTimer) this.armStartTimer(token)
    this.abandonReload = this.deps.reloadForPreset({
      shown: () => this.dispatch({ type: 'promptShown', token }),
      stay: () => this.dispatch({ type: 'stay', token }),
      repeated: () => this.dispatch({ type: 'reloadRepeated', token })
    })
  }

  /** The deferred placement (see its `place`): the placed scale follows the values, throttled. */
  private placeAfterValues(): void {
    const sent = this.sends.lastScale
    this.place()
    if (this.sends.lastScale !== sent && this.mechanism === 'device') this.scaleChanged()
  }

  /**
   * Place the view at the turned device, then send. Chrome's slim rotate sends the metrics at the placed scale,
   * so it runs only once the view is placed at the new device: while the view is out (held out for a capture,
   * hidden, below the fit floor) the frame's fit is still the old orientation's, and the full in-place apply
   * goes out instead; the scale follows at the next placement (`placement`).
   */
  private rotate(generation: number): void {
    this.place()
    const profile = this.profile()
    if (profile !== null && this.deps.frame.placedDevice === profile.id) return void this.sends.rotate(generation)
    void this.sends.sendAll(generation)
  }

  private place(): void {
    const profile = this.profile()
    const mechanism = this.mechanism
    const mode: PageMode = profile === null ? 'full' : mechanism === 'device' ? { device: profile } : { width: profile.width }
    this.placing = true
    try {
      this.deps.frame.setMode(mode)
    } finally {
      this.placing = false
    }
  }

  private scaleChanged(): void {
    this.dispatch({ type: 'scaleChanged' })
    this.sends.scaleChanged()
  }

  /** Read the facts once the apply or re-assert before it settled (read earlier, they show a cleared document). */
  private verify(generation: number): void {
    const profile = this.profile()
    if (!this.canVerify() || profile === null) return
    void this.sends.settled.then(() => {
      const port = this.port
      if (port === null || !this.canVerify() || generation !== this.state.generation) return
      withTimeout(this.sends.faulted(port.readFacts()), DEVICE_COMMAND_TIMEOUT_MS, 'device facts')
        .then((facts) => {
          const match = this.matches(profile, facts)
          this.lastVerify = { generation, match, at: this.deps.clock.now() }
          this.dispatch({ type: 'verified', generation, match })
        })
        .catch((error: unknown) => logger.debug('Browser tab device facts not read', { error: errorName(error) }))
    })
  }

  /** A frozen page answers nothing (025-FR-028); Erfana's own pages are not emulated. */
  private canVerify(): boolean {
    return this.port !== null && this.port.attached && !this.dormant() && !this.state.frozen
  }

  private matches(profile: DeviceProfile, facts: DeviceFacts | null): boolean {
    return factsMatch(profile, facts, this.zoom(), this.touchSuspended)
  }
}
