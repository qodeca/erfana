// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The part of a tab's CDP session pick mode uses, and the small read helpers
 * on top of it (spec 025, solution design § 4, § 5; ADR 0007 decisions 3, 4
 * and 10).
 *
 * Every command still goes through `BrowserCdpSession.send` and its
 * allow-list; this module adds nothing the list does not allow. Page
 * functions are the pinned ones of `cdp/cdpPickFunctions.ts`.
 *
 * - {@link PickReader.call} turns the session's synchronous refusals into
 *   rejections, so a caller has one failure path.
 * - {@link PageCallGate}: before the page freezes, the gate closes – every
 *   new page function is refused at once, unsent, and the calls still in
 *   flight are counted, so `Debugger.pause` never meets a call that would
 *   then never answer (ADR 0008 decision 3; plan D10).
 * - Isolated worlds (`Page.createIsolatedWorld`, the pinned world name) are
 *   created once per frame and cached until {@link PickReader.reset} – a new
 *   document, a frame gone, or pick mode ending.
 * - Object handles live in the pick object group and are released at
 *   {@link PickReader.releaseAll}.
 */
import type { LogSnapshot } from '../cdp/browserLogBuffer'
import type { BrowserCdpSessionEvents, CdpTargetInfo, HangProbeControl } from '../cdp/cdpSessionTypes'
import type { Clock, TimerHandle } from '../../../../shared/clock'
import { ISOLATED_WORLD_NAME, PICK_OBJECT_GROUP, type CdpPageFunction } from '../cdp/cdpPinned'
import { isRecord } from '../cdp/cdpTypes'

/** The session surface pick mode needs; `BrowserCdpSession` fits it. */
export interface PickCdp {
  readonly attached: boolean
  readonly hangProbe: HangProbeControl
  send(method: string, params?: unknown, sessionKey?: string): Promise<unknown>
  attachedTargets(): readonly CdpTargetInfo[]
  on<K extends keyof BrowserCdpSessionEvents>(event: K, listener: (payload: BrowserCdpSessionEvents[K]) => void): () => void
  enablePickDomains(): Promise<void>
  disablePickDomains(): Promise<void>
  logSnapshot(): LogSnapshot
}

/** The top target's session key (`BrowserCdpSession.TOP_TARGET`). */
export const TOP_SESSION = ''

/** One DOM node, as pick mode names it: the session that owns it, its backend id and its frame. */
export interface PickNode {
  readonly sessionKey: string
  readonly backendNodeId: number
  readonly frameId: string
}

/** Whether two handles name the same node. */
export function sameNode(a: PickNode, b: PickNode): boolean {
  return a.sessionKey === b.sessionKey && a.backendNodeId === b.backendNodeId
}

/** Thrown when a page function threw or returned nothing usable. */
export class PickReadError extends Error {
  constructor(readonly fn: string) {
    super(`Pick read failed: ${fn}`)
    this.name = 'PickReadError'
  }
}

/** `value` when `raw` is a CDP `{ result: { value } }` answer with no exception. */
function resultValue(fn: string, raw: unknown): unknown {
  if (!isRecord(raw) || raw.exceptionDetails !== undefined || !isRecord(raw.result)) throw new PickReadError(fn)
  return raw.result
}

/** The commands that run page code: the ones a paused page never answers (ADR 0008 probe). */
export const PAGE_FUNCTION_METHODS: ReadonlySet<string> = new Set(['Runtime.callFunctionOn', 'Runtime.evaluate'])

/**
 * The page-call gate of the freeze (plan D10). Open, it only counts the page
 * functions in flight; closed, {@link PickReader.call} refuses every new one
 * with `PickReadError('gated')` and sends nothing. It opens again when the
 * page resumes or the capture is released.
 */
export class PageCallGate {
  private closedNow = false
  private inFlight = 0
  private readonly idle: Array<() => void> = []

  get isClosed(): boolean {
    return this.closedNow
  }

  /** Page functions sent and not answered yet. */
  get pending(): number {
    return this.inFlight
  }

  close(): void {
    this.closedNow = true
  }

  open(): void {
    this.closedNow = false
  }

  /** Count `call` while it is in flight. */
  track(call: Promise<unknown>): Promise<unknown> {
    this.inFlight++
    const done = (): void => {
      this.inFlight--
      if (this.inFlight === 0) for (const wake of this.idle.splice(0)) wake()
    }
    call.then(done, done)
    return call
  }

  /**
   * Whether every page function in flight answered within `ms` – true at
   * once when none is. False means the page's main thread is blocked, and a
   * pause sent now could leave a call that never answers.
   */
  drained(ms: number, clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>): Promise<boolean> {
    if (this.inFlight === 0) return Promise.resolve(true)
    return new Promise((resolve) => {
      const pending: { timer?: TimerHandle } = {}
      const wake = (): void => {
        clock.clearTimeout(pending.timer)
        resolve(true)
      }
      this.idle.push(wake)
      pending.timer = clock.setTimeout(() => {
        const at = this.idle.indexOf(wake)
        if (at >= 0) this.idle.splice(at, 1)
        resolve(this.inFlight === 0)
      }, ms)
    })
  }
}

export class PickReader {
  private readonly worlds = new Map<string, Promise<number>>()
  /** Closed around a freeze: page functions are refused, unsent (plan D10). */
  readonly gate = new PageCallGate()
  /**
   * Told of every command once the session took it, in send order. Null in
   * production; only the pick test hook sets it (through
   * `BrowserPicks.cdpSent`), to show no page function goes out while the
   * page is paused (plan D10).
   */
  onSent: ((method: string, sessionKey: string) => void) | null = null

  constructor(private readonly cdp: PickCdp) {}

  /** Send one command; a synchronous refusal, or a page function while the gate is closed, becomes a rejection. */
  call(method: string, params: unknown, sessionKey: string): Promise<unknown> {
    const pageFunction = PAGE_FUNCTION_METHODS.has(method)
    if (pageFunction && this.gate.isClosed) return Promise.reject(new PickReadError('gated'))
    try {
      const sent = this.cdp.send(method, params, sessionKey)
      this.onSent?.(method, sessionKey)
      return pageFunction ? this.gate.track(sent) : sent
    } catch (error) {
      return Promise.reject(error)
    }
  }

  /** Forget the isolated worlds (a new document, a frame gone, pick mode ended). */
  reset(): void {
    this.worlds.clear()
  }

  /** Forget the isolated worlds of one session (its target went). */
  forgetSession(sessionKey: string): void {
    for (const key of [...this.worlds.keys()]) if (key.startsWith(`${sessionKey}|`)) this.worlds.delete(key)
  }

  /** Release every pick handle in every attached frame target. Never rejects. */
  async releaseAll(): Promise<void> {
    const keys = this.cdp.attachedTargets().map((t) => t.sessionKey)
    await Promise.all(
      keys.map((key) => this.call('Runtime.releaseObjectGroup', { objectGroup: PICK_OBJECT_GROUP }, key).catch(() => undefined))
    )
  }

  /**
   * A handle to `node` in Erfana's isolated world (`world: 'isolated'`) or in
   * the page's main world (`'main'`, the React lookup only).
   */
  async resolve(node: PickNode, world: 'isolated' | 'main'): Promise<string> {
    const base = { backendNodeId: node.backendNodeId, objectGroup: PICK_OBJECT_GROUP }
    if (world === 'main') return objectIdOf(await this.call('DOM.resolveNode', base, node.sessionKey))
    try {
      const executionContextId = await this.world(node)
      return objectIdOf(await this.call('DOM.resolveNode', { ...base, executionContextId }, node.sessionKey))
    } catch {
      // A stale world (the frame got a new document): make a fresh one once.
      this.worlds.delete(worldKey(node))
      const executionContextId = await this.world(node)
      return objectIdOf(await this.call('DOM.resolveNode', { ...base, executionContextId }, node.sessionKey))
    }
  }

  /** Run a pinned function on `objectId` and return its value. */
  async callValue(sessionKey: string, objectId: string, fn: CdpPageFunction, args: readonly unknown[] = []): Promise<unknown> {
    const raw = await this.call('Runtime.callFunctionOn', this.callParams(objectId, fn, args, true), sessionKey)
    const result = resultValue(fn.name, raw) as Record<string, unknown>
    return result.value
  }

  /** Run a pinned function on `objectId` and return the handle it returned, or null. */
  async callObject(sessionKey: string, objectId: string, fn: CdpPageFunction, args: readonly unknown[] = []): Promise<string | null> {
    const raw = await this.call('Runtime.callFunctionOn', this.callParams(objectId, fn, args, false), sessionKey)
    const result = resultValue(fn.name, raw) as Record<string, unknown>
    return typeof result.objectId === 'string' && result.objectId !== '' ? result.objectId : null
  }

  /**
   * Run a pinned function on `objectId` that returns an `Error` by handle, and
   * give that error's stack text, or null when the result is not an error. The
   * handle stays in the pick object group until {@link releaseAll}.
   *
   * The text comes from one more call on that handle only: `Runtime.getProperties`,
   * own properties, the `stack` property's stored string. Electron 44's V8 wrote the
   * stack into the handle's description as well; Electron 46's V8 leaves the frames
   * out when the handle came from a side-effect-free call, so the description is only
   * the message (electron-46-breaking-changes.md row 46-10). The extra call is safe:
   * the handle itself still comes from the side-effect-free pinned function, and the
   * inspector reads an own data property's stored value without running page code –
   * an accessor (a page that replaced `stack` with a getter) is listed with its
   * getter, which is never called, and gives no text here. The description stays the
   * fallback when no stored string is there.
   */
  async callErrorDescription(sessionKey: string, objectId: string, fn: CdpPageFunction): Promise<string | null> {
    const raw = await this.call('Runtime.callFunctionOn', this.callParams(objectId, fn, [], false), sessionKey)
    const result = resultValue(fn.name, raw) as Record<string, unknown>
    if (result.subtype !== 'error') return null
    const description = typeof result.description === 'string' ? result.description : null
    if (typeof result.objectId !== 'string' || result.objectId === '') return description
    return (await this.storedStack(sessionKey, result.objectId)) ?? description
  }

  /** The `stack` own data property's string of the error handle `objectId`, or null (see {@link callErrorDescription}). */
  private async storedStack(sessionKey: string, objectId: string): Promise<string | null> {
    const raw = await this.call(
      'Runtime.getProperties',
      { objectId, ownProperties: true, accessorPropertiesOnly: false, generatePreview: false, nonIndexedPropertiesOnly: true },
      sessionKey
    ).catch(() => null)
    const props = (raw as { result?: unknown } | null)?.result
    if (!Array.isArray(props)) return null
    const stack = props.find((p): p is { name: string; value?: { type?: unknown; value?: unknown } } => typeof p === 'object' && p !== null && (p as { name?: unknown }).name === 'stack')
    return stack?.value?.type === 'string' && typeof stack.value.value === 'string' ? stack.value.value : null
  }

  /** Run a pinned function on `node` in the isolated world. */
  async valueOn(node: PickNode, fn: CdpPageFunction, args: readonly unknown[] = []): Promise<unknown> {
    return this.callValue(node.sessionKey, await this.resolve(node, 'isolated'), fn, args)
  }

  private callParams(objectId: string, fn: CdpPageFunction, args: readonly unknown[], byValue: boolean): Record<string, unknown> {
    return {
      functionDeclaration: fn.source,
      objectId,
      throwOnSideEffect: fn.throwOnSideEffect,
      returnByValue: byValue,
      silent: true,
      objectGroup: PICK_OBJECT_GROUP,
      userGesture: false,
      awaitPromise: false,
      ...(args.length === 0 ? {} : { arguments: args.map((value) => ({ value })) })
    }
  }

  private world(node: PickNode): Promise<number> {
    const key = worldKey(node)
    let world = this.worlds.get(key)
    if (world === undefined) {
      world = this.call('Page.createIsolatedWorld', { frameId: node.frameId, worldName: ISOLATED_WORLD_NAME, grantUniveralAccess: false }, node.sessionKey).then(
        (raw) => {
          const id = isRecord(raw) ? raw.executionContextId : undefined
          if (typeof id !== 'number') throw new PickReadError('createIsolatedWorld')
          return id
        }
      )
      world.catch(() => this.worlds.delete(key))
      this.worlds.set(key, world)
    }
    return world
  }
}

const worldKey = (node: PickNode): string => `${node.sessionKey}|${node.frameId}`

function objectIdOf(raw: unknown): string {
  const object = isRecord(raw) ? raw.object : undefined
  const id = isRecord(object) ? object.objectId : undefined
  if (typeof id !== 'string' || id === '') throw new PickReadError('resolveNode')
  return id
}

/** A number field of a CDP answer, or `fallback`. */
export function numberField(raw: unknown, key: string, fallback = 0): number {
  const value = isRecord(raw) ? raw[key] : undefined
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** A string field of a CDP answer, or `''`. */
export function stringField(raw: unknown, key: string): string {
  const value = isRecord(raw) ? raw[key] : undefined
  return typeof value === 'string' ? value : ''
}
