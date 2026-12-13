// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One view's DevTools-protocol session (spec 025 solution design § 4.1, § 5,
 * § 6.3; ADR 0007 decisions 1–3; 025-NFR-001 bullet 2).
 *
 * The ONLY code that calls `webContents.debugger.sendCommand` – a test fails
 * on any other caller under `src/main`. Every command goes through
 * {@link BrowserCdpSession.send}, which checks it against the allow-list of
 * the session's kind (`cdpAllowList.ts`) before anything is sent.
 *
 * What it does:
 * - The browser identity (025-FR-024, `site/browserUserAgent.ts`) goes to every
 *   target first: a waiting child has it before it runs, the top before its first load.
 *   It is one of three (desktop, Phone, Tablet – #499), changed only by
 *   {@link BrowserCdpSession.setIdentity}; a frame target that attaches then
 *   gets touch as the start payload says (`PageDeviceMode`), before its resume.
 * - Attaches, then `Target.setAutoAttach` with the fixed flattened options.
 *   Each child target (frame, worker, service worker) gets its enables sent
 *   without awaiting each, then `Runtime.runIfWaitingForDebugger` (P6) on a
 *   later task – see {@link RESUME_DELAY_MS} for why it must not go out from
 *   inside the attach event. The `targetAttached` event fires before the
 *   run, so a caller (the freeze) can queue its own commands ahead of it.
 * - `Runtime`, `Log` and `Network` on every target while browsing; failed
 *   requests come from `Network` by default, as only it sees a dedicated
 *   worker's (commit-8 probe, P1); `failedRequestSource: 'log'` stays;
 *   `DOM`, `CSS` and `Overlay` only between {@link enablePickDomains} and
 *   {@link disablePickDomains} (A12). `Page` is never turned on here: dialogs
 *   own it (ADR 0011), and its dialog events, when on, feed the hang probe.
 * - Flood budget per target (S6, `cdpFloodBudget.ts`): only the events the
 *   collector reads count, log and network events each against their own
 *   limit; over either, that target's log domains go off until the next
 *   navigation (`cdpTargetLogs.ts`), and the log snapshot says "logs truncated".
 * - Console objects released after each console call is copied (P7).
 * - The hang probe on the top target (025-FR-056).
 * - A debugger detach it did not ask for (the view closing, or anything
 *   else) is recorded and announced as `detached` (Q5, S-9). Opening DevTools
 *   does not detach it (commit-8 probe, Electron 44.9.3).
 *
 * New documents: the top target's `Runtime.executionContextsCleared` clears
 * every frame's logs; a frame's new default context clears that frame's. A
 * target whose logs the flood budget turned off misses those events, so the
 * view's `did-navigate` (top) and `did-frame-navigate` (sub-frames, coarse:
 * any sub-frame navigation re-arms every flooded child target) re-enable it.
 */
import type { Clock } from '../../../../shared/clock'
import { mainClock } from '../../../utils/mainClock'
import { logger } from '../../LoggingService'
import { BrowserHangProbe } from './browserHangProbe'
import { BrowserLogBuffer, type LogSnapshot } from './browserLogBuffer'
import { CdpLogCollector, type FailedRequestSource, type LogScope } from './cdpLogCollector'
import { CdpRefusedError, checkCdpCommand, PICK_ONLY_DOMAINS, type CdpSessionKind } from './cdpAllowList'
import { AUTO_ATTACH_PARAMS, EMIT_ON, HANG_PROBE_EVALUATE_PARAMS, TOUCH_ON } from './cdpPinned'
import { ErfanaWorlds } from './cdpIsolatedWorlds'
import { CdpTargetLogs, detachCause, isFrameTarget, newTargetRecord, originOf, TOP_TARGET, type TargetRecord } from './cdpTargetLogs'
import {
  isRecord,
  type CdpDetachListener,
  type CdpMessageListener,
  type CdpWebContents,
  type DidFrameNavigateListener,
  type DidNavigateListener
} from './cdpTypes'
import { EventHub } from './eventHub'
import { presentedIdentity, userAgentOverrideMethod, type IdentityId } from '../site/browserUserAgent'
import type { BrowserCdpSessionEvents, CdpDetachInfo, CdpTargetInfo, HangProbeControl } from './cdpSessionTypes'

export type { BrowserCdpSessionEvents, CdpDetachCause, CdpDetachInfo, CdpProtocolEvent, CdpTargetInfo, HangProbeControl } from './cdpSessionTypes'
export type { HangProbeEvent } from './browserHangProbe'
export type { LogSnapshot, LoggedConsoleEntry, LoggedFailedRequest } from './browserLogBuffer'
export type { CdpSessionKind } from './cdpAllowList'
export { CdpRefusedError } from './cdpAllowList'
export { CONSOLE_RELEASE_DELAY_MS, TARGET_CLOSED_REASON, TOP_TARGET } from './cdpTargetLogs'

/**
 * Delay before a waiting child is resumed: a new task, never the attach
 * event's call stack. Electron emits `Target.attachedToTarget` synchronously
 * from inside Chromium's navigation throttle, before it defers; a resume sent
 * there (or from a microtask) clears the throttle without resuming it, and
 * the cross-site frame never commits (commit-8 probe, Electron 44.9.3).
 */
export const RESUME_DELAY_MS = 0

/** What a frame target gets after its identity when it attaches: touch emulation on or not (#499). */
export type StartPayloadProvider = (target: CdpTargetInfo) => { readonly touch: boolean }

const NO_START_PAYLOAD: StartPayloadProvider = () => ({ touch: false })

export interface BrowserCdpSessionOptions {
  readonly kind: CdpSessionKind
  readonly clock?: Clock
  /** Where failed requests come from (default `network`: only it sees a worker's, commit-8 probe). */
  readonly failedRequestSource?: FailedRequestSource
  /** The identity every target gets before it runs (025-FR-024; default: `desktop`); `null` sends none. */
  readonly identity?: IdentityId | null
  /** Leave Electron's development security warnings out of the logs (`electronPrintsSecurityWarnings`; default off). */
  readonly dropElectronSecurityWarnings?: boolean
}

const LOG_DOMAINS = ['Runtime.', 'Log.', 'Network.']
const isLogEvent = (method: string): boolean => LOG_DOMAINS.some(d => method.startsWith(d))
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export class BrowserCdpSession {
  readonly kind: CdpSessionKind
  private readonly clock: Clock
  private readonly source: FailedRequestSource
  /** Which of the three identities every target presents (#499); `null` sends none. Only {@link setIdentity} changes it. */
  private identity: IdentityId | null
  /** What a frame target gets after its identity when it attaches (#499 plan § 1.3); `PageDeviceMode` installs it. */
  private startPayload: StartPayloadProvider = NO_START_PAYLOAD
  private readonly hub = new EventHub<BrowserCdpSessionEvents>('Browser CDP')
  private readonly buffer: BrowserLogBuffer
  private readonly collector: CdpLogCollector
  private readonly probe: BrowserHangProbe
  private readonly logs: CdpTargetLogs
  private readonly targets = new Map<string, TargetRecord>()
  /** Erfana's isolated worlds on the top target: the only contexts the facts read may name (#499). */
  readonly worlds = new ErfanaWorlds()
  private contents: CdpWebContents | null = null
  private topUrl = ''
  private pickActive = false
  private lastDetachInfo: CdpDetachInfo | null = null

  constructor(options: BrowserCdpSessionOptions) {
    this.kind = options.kind
    this.clock = options.clock ?? mainClock
    this.source = options.failedRequestSource ?? 'network'
    this.identity = options.identity === undefined ? 'desktop' : options.identity
    this.buffer = new BrowserLogBuffer(this.clock)
    this.collector = new CdpLogCollector(this.buffer, this.source, { dropElectronSecurityWarnings: options.dropElectronSecurityWarnings === true })
    this.probe = new BrowserHangProbe({
      clock: this.clock,
      evaluate: () => this.send('Runtime.evaluate', HANG_PROBE_EVALUATE_PARAMS),
      onEvent: event => this.hub.emit('hang', event)
    })
    this.probe.suspend('detached')
    this.logs = new CdpTargetLogs({
      clock: this.clock,
      source: this.source,
      buffer: this.buffer,
      fire: (method, sessionKey, params) => this.fire(method, sessionKey, params),
      isCurrent: (target) => this.targets.get(target.sessionKey) === target,
      rootFrameKey: (target) => this.scope(target).rootFrameKey,
      onTruncated: (target) => this.hub.emit('logsTruncated', this.info(target))
    })
  }

  get attached(): boolean {
    return this.contents !== null
  }

  /** The last detach Erfana did not ask for, or null. */
  get lastDetach(): CdpDetachInfo | null {
    return this.lastDetachInfo
  }

  get hangProbe(): HangProbeControl {
    return this.probe
  }

  get pickDomainsEnabled(): boolean {
    return this.pickActive
  }

  on<K extends keyof BrowserCdpSessionEvents>(event: K, listener: (payload: BrowserCdpSessionEvents[K]) => void): () => void {
    return this.hub.on(event, listener)
  }

  /**
   * Attaches to `contents`'s debugger and starts auto-attach, logs and the
   * hang probe. Call when the view is built, before its first load.
   *
   * @throws Error when already attached, when `contents` is destroyed, or when
   *   Electron refuses the attach (another client holds the debugger)
   */
  attach(contents: CdpWebContents): void {
    if (this.contents) throw new Error('BrowserCdpSession is already attached')
    if (contents.isDestroyed()) throw new Error('Cannot attach to a destroyed webContents')
    const dbg = contents.debugger
    dbg.attach('1.3')
    this.contents = contents
    this.lastDetachInfo = null
    dbg.on('message', this.onMessage)
    dbg.on('detach', this.onDetach)
    contents.on('did-navigate', this.onDidNavigate)
    contents.on('did-frame-navigate', this.onDidFrameNavigate)
    const top = this.addTarget(TOP_TARGET, '', 'page', '', null)
    this.startTarget(top)
    this.probe.resume('detached')
    this.probe.start()
  }

  /** Detaches on Erfana's own initiative (view teardown). Emits nothing. Idempotent. */
  detach(): void {
    const contents = this.contents
    if (!contents) return
    this.teardown()
    try {
      if (!contents.isDestroyed() && contents.debugger.isAttached()) contents.debugger.detach()
    } catch (error) {
      logger.debug('Browser CDP: detach failed', { error: String(error) })
    }
  }

  /**
   * Sends `method` to the target `sessionKey` (default: the top target).
   *
   * @throws CdpRefusedError synchronously, before anything is sent, when the
   *   allow-list refuses the method or its params, when a pick-only domain is
   *   used outside pick mode, or when `Runtime.evaluate` names a child target
   * @throws Error synchronously when not attached or the target is unknown
   */
  send(method: string, params?: unknown, sessionKey: string = TOP_TARGET): Promise<unknown> {
    const domain = method.slice(0, method.indexOf('.'))
    if (PICK_ONLY_DOMAINS.includes(domain) && !method.endsWith('.disable') && !this.pickActive) {
      throw this.refused(method, 'pick mode is off')
    }
    if (method === 'Runtime.evaluate' && sessionKey !== TOP_TARGET) throw this.refused(method, 'top target only')
    const checked = this.check(method, params, sessionKey)
    const contents = this.contents
    if (!contents) throw new Error('BrowserCdpSession is not attached')
    if (!this.targets.has(sessionKey)) throw new Error('Unknown CDP target')
    return this.worlds.watch(method, checked, sessionKey, contents.debugger.sendCommand(method, checked, sessionKey === TOP_TARGET ? undefined : sessionKey))
  }

  /** The identity every target presents now (#499), or `null`. */
  get identityId(): IdentityId | null {
    return this.identity
  }

  /**
   * Present `id` on every attached target, and on every target that attaches
   * from now on (#499 plan § 1.3). Takes an id, never a value, so no caller
   * can present a fourth identity. Resolves when the top target answered;
   * a child's failure (a target that vanished) is logged only.
   *
   * @throws Error synchronously when not attached
   */
  setIdentity(id: IdentityId): Promise<void> {
    if (!this.contents) throw new Error('BrowserCdpSession is not attached')
    this.identity = id
    const params = presentedIdentity(id)
    const sends = [...this.targets.values()].map((t) => {
      const sent = this.sendAsync(userAgentOverrideMethod(t.type), params, t.sessionKey)
      return t.sessionKey === TOP_TARGET ? sent : sent.catch((error) => logger.debug('Browser CDP: identity failed on a child', { error: String(error) }))
    })
    return Promise.all(sends).then(() => undefined)
  }

  /** Install what a frame target gets after its identity when it attaches (#499 plan § 1.3). */
  setStartPayload(provider: StartPayloadProvider): void {
    this.startPayload = provider
  }

  /**
   * Detach the debugger as if something outside Erfana had, so the real
   * `detached` path runs (#499 fault `detach`). E2e builds only.
   *
   * @throws Error outside an e2e build
   */
  detachForTest(): void {
    if (!__ERFANA_TEST_HOOKS__) throw new Error('detachForTest is available in e2e builds only')
    const contents = this.contents
    if (contents && !contents.isDestroyed() && contents.debugger.isAttached()) contents.debugger.detach()
  }

  /** Every attached target, the top one first. */
  attachedTargets(): readonly CdpTargetInfo[] {
    return [...this.targets.values()].map(({ sessionKey, targetId, type, url }) => ({ sessionKey, targetId, type, url }))
  }

  /** The recent console entries and failed requests, frozen, as of now (025-FR-038, 025-FR-053). */
  logSnapshot(): LogSnapshot {
    return this.buffer.snapshot()
  }

  /**
   * Turns `DOM`, `CSS` and `Overlay` on in every frame target (pick mode
   * starts). Frames attaching later get them too, until
   * {@link disablePickDomains}.
   *
   * @throws when the top target refuses them (child failures are logged only)
   */
  async enablePickDomains(): Promise<void> {
    if (this.kind !== 'tab') throw this.refused('DOM.enable', `not allowed for the ${this.kind} kind`)
    this.pickActive = true
    const top = this.sendAll(['DOM.enable', 'CSS.enable', 'Overlay.enable'], TOP_TARGET)
    for (const target of this.targets.values()) {
      if (target.sessionKey !== TOP_TARGET && isFrameTarget(target)) this.enablePickOn(target)
    }
    await top
  }

  /** Turns `DOM`, `CSS` and `Overlay` off in every frame target (every pick end). Never rejects. */
  async disablePickDomains(): Promise<void> {
    this.pickActive = false
    if (!this.contents) return
    const sends = [...this.targets.values()]
      .filter(isFrameTarget)
      .map(t => this.sendAll(['Overlay.disable', 'CSS.disable', 'DOM.disable'], t.sessionKey).catch(() => undefined))
    await Promise.all(sends)
  }

  private check(method: string, params: unknown, sessionKey: string): ReturnType<typeof checkCdpCommand> {
    try {
      return checkCdpCommand(this.kind, method, params, sessionKey, { isErfanaWorld: (id) => this.worlds.has(id) })
    } catch (error) {
      if (error instanceof CdpRefusedError) logger.warn('Browser CDP: command refused', { method, rule: error.rule })
      throw error
    }
  }

  private refused(method: string, rule: string): CdpRefusedError {
    logger.warn('Browser CDP: command refused', { method, rule })
    return new CdpRefusedError(method, rule)
  }

  /** {@link send}, with a synchronous refusal turned into a rejection. */
  private sendAsync(method: string, params: unknown, sessionKey: string): Promise<unknown> {
    try {
      return this.send(method, params, sessionKey)
    } catch (error) {
      return Promise.reject(error)
    }
  }

  /** Sends `methods` in order without awaiting each; resolves when all are answered. */
  private sendAll(methods: readonly string[], sessionKey: string): Promise<void> {
    return Promise.all(methods.map(m => this.sendAsync(m, undefined, sessionKey))).then(() => undefined)
  }

  /** Fire and forget: a failure (a target that vanished) is logged at debug level only. */
  private fire(method: string, sessionKey: string, params?: unknown): void {
    this.sendAsync(method, params, sessionKey).catch(error =>
      logger.debug('Browser CDP: command failed', { method, error: String(error) })
    )
  }

  private enablePickOn(target: TargetRecord): void {
    this.sendAll(['DOM.enable', 'CSS.enable', 'Overlay.enable'], target.sessionKey).catch(error =>
      logger.debug('Browser CDP: pick domains failed on a frame', { error: String(error) })
    )
  }

  private addTarget(sessionKey: string, targetId: string, type: string, url: string, parentKey: string | null): TargetRecord {
    const record = newTargetRecord(this.clock, { sessionKey, targetId, type, url }, parentKey)
    this.targets.set(sessionKey, record)
    return record
  }

  /**
   * The identity, then – on a frame target – touch and mouse-to-touch as the
   * start payload says, then auto-attach and the log domains, each sent
   * without awaiting the last. A waiting child's resume goes out on a later
   * task ({@link RESUME_DELAY_MS}), so it follows all of these.
   */
  private startTarget(target: TargetRecord): void {
    if (this.identity !== null) this.fire(userAgentOverrideMethod(target.type), target.sessionKey, presentedIdentity(this.identity))
    if (isFrameTarget(target) && target.sessionKey !== TOP_TARGET) {
      const payload = this.startPayload(this.info(target))
      if (payload.touch) {
        this.fire('Emulation.setTouchEmulationEnabled', target.sessionKey, TOUCH_ON)
        this.fire('Emulation.setEmitTouchEventsForMouse', target.sessionKey, EMIT_ON)
      }
    }
    this.fire('Target.setAutoAttach', target.sessionKey, AUTO_ATTACH_PARAMS)
    this.logs.enable(target)
  }

  private info(target: TargetRecord): CdpTargetInfo {
    return { sessionKey: target.sessionKey, targetId: target.targetId, type: target.type, url: target.url }
  }

  private scope(target: TargetRecord): LogScope {
    const isTop = target.sessionKey === TOP_TARGET
    return {
      sessionKey: target.sessionKey,
      rootFrameKey: isTop ? 'top' : target.targetId,
      rootOrigin: () => originOf(isTop ? this.topUrl : target.url)
    }
  }

  private readonly onMessage: CdpMessageListener = (_event, method, params, sessionId) => {
    const target = this.targets.get(sessionId ?? TOP_TARGET)
    if (!target) return
    if (target.budget.count(method, params)) this.logs.tripped(target)
    if (target.sessionKey === TOP_TARGET) this.worlds.topEvent(method, params)
    if (!isLogEvent(method)) {
      this.protocolEvent(target, method, params)
      return
    }
    if (target.logsOff) return
    if (method === 'Runtime.executionContextsCleared' && target.sessionKey === TOP_TARGET) this.buffer.clearAll()
    if (this.collector.handle(this.scope(target), method, params)) this.logs.scheduleRelease(target)
  }

  private protocolEvent(target: TargetRecord, method: string, params: unknown): void {
    if (method === 'Target.attachedToTarget') this.childAttached(target, params)
    else if (method === 'Target.detachedFromTarget') this.childDetached(params)
    else if (target.sessionKey === TOP_TARGET && method === 'Page.javascriptDialogOpening') this.probe.suspend('dialog')
    else if (target.sessionKey === TOP_TARGET && method === 'Page.javascriptDialogClosed') this.probe.resume('dialog')
    this.hub.emit('protocolEvent', { target: this.info(target), method, params })
  }

  private childAttached(parent: TargetRecord, params: unknown): void {
    if (!isRecord(params) || !isRecord(params.targetInfo)) return
    const sessionKey = str(params.sessionId)
    if (!sessionKey || this.targets.has(sessionKey)) return
    const info = params.targetInfo
    const child = this.addTarget(sessionKey, str(info.targetId), str(info.type), str(info.url), parent.sessionKey)
    this.startTarget(child)
    if (this.pickActive && isFrameTarget(child)) this.enablePickOn(child)
    this.hub.emit('targetAttached', this.info(child))
    if (params.waitingForDebugger === true) this.scheduleResume(child)
  }

  /** Resumes a waiting child on a later task ({@link RESUME_DELAY_MS}); its removal clears the timer. */
  private scheduleResume(target: TargetRecord): void {
    target.resume = this.clock.setTimeout(() => {
      target.resume = undefined
      this.fire('Runtime.runIfWaitingForDebugger', target.sessionKey)
    }, RESUME_DELAY_MS)
  }

  private childDetached(params: unknown): void {
    if (!isRecord(params)) return
    const target = this.targets.get(str(params.sessionId))
    if (!target || target.sessionKey === TOP_TARGET) return
    this.removeTarget(target)
  }

  /** Removes `target` and every target attached through it. */
  private removeTarget(target: TargetRecord): void {
    for (const child of [...this.targets.values()]) {
      if (child.parentKey === target.sessionKey) this.removeTarget(child)
    }
    this.targets.delete(target.sessionKey)
    this.clearTimers(target)
    this.collector.forgetTarget(target.sessionKey)
    // A frame target goes when its frame is removed or gets a cross-site
    // document: its entries go with it. A worker's stay – its failed requests
    // count for the tab after it ends (025-FR-038).
    if (target.type === 'iframe') this.buffer.clearFrame(target.targetId)
    this.hub.emit('targetDetached', this.info(target))
  }

  private clearTimers(target: TargetRecord): void {
    this.clock.clearTimeout(target.release)
    this.clock.clearTimeout(target.resume)
    target.release = undefined
    target.resume = undefined
  }

  private readonly onDidNavigate: DidNavigateListener = (_event, url) => {
    this.topUrl = url
    this.worlds.clear()
    const top = this.targets.get(TOP_TARGET)
    if (!top) return
    // With its logs on, the top target's executionContextsCleared already
    // cleared the frames, in order with the new document's first entries.
    if (top.logsOff) this.buffer.clearAll()
    this.logs.rearm(top)
  }

  private readonly onDidFrameNavigate: DidFrameNavigateListener = (_event, _url, _code, _text, isMainFrame) => {
    if (isMainFrame) return
    for (const target of this.targets.values()) {
      if (target.sessionKey !== TOP_TARGET && target.logsOff) this.logs.rearm(target)
    }
  }

  private readonly onDetach: CdpDetachListener = (_event, reason) => {
    const contents = this.contents
    if (!contents) return
    const cause = detachCause(contents, reason)
    this.teardown()
    this.lastDetachInfo = { cause, reason }
    logger.info('Browser CDP: debugger detached', { cause, reason })
    this.hub.emit('detached', this.lastDetachInfo)
  }

  private teardown(): void {
    const contents = this.contents
    if (!contents) return
    this.contents = null
    contents.debugger.removeListener('message', this.onMessage)
    contents.debugger.removeListener('detach', this.onDetach)
    contents.removeListener('did-navigate', this.onDidNavigate)
    contents.removeListener('did-frame-navigate', this.onDidFrameNavigate)
    for (const target of this.targets.values()) this.clearTimers(target)
    this.targets.clear()
    this.worlds.clear()
    this.collector.reset()
    this.pickActive = false
    this.probe.suspend('detached')
    this.probe.stop()
  }
}
