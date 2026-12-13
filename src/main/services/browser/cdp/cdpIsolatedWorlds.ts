// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The execution contexts of Erfana's isolated world on a session's top
 * target (#499 plan § 1.6; ADR 0007 amendment): the ids
 * `Page.createIsolatedWorld` answered for `ISOLATED_WORLD_NAME` there, for
 * the document now shown. The device-facts `Runtime.evaluate` may name
 * only one of them (`cdpAllowList.ts`), never the page's own world, and
 * reads only a world of the top frame: a same-site iframe shares the top
 * target, so the pick's world in it is recorded too (SEC-L1).
 *
 * Cleared with the document: the top target's
 * `Runtime.executionContextsCleared`, the view's `did-navigate` and a
 * detach. An answer that arrives after a clear is not recorded – it names a
 * context of the document before.
 */
import { ISOLATED_WORLD_NAME } from './cdpPinned'
import { isRecord, TOP_TARGET } from './cdpTypes'

export class ErfanaWorlds {
  private readonly ids = new Set<number>()
  /** The newest world recorded per frame id. */
  private readonly newest = new Map<string, number>()
  /** Raised by every clear: an answer of an older document is dropped. */
  private epoch = 0

  /** Whether `contextId` is one of Erfana's isolated worlds in the document now shown. */
  has(contextId: unknown): boolean {
    return typeof contextId === 'number' && this.ids.has(contextId)
  }

  /** The newest world recorded in frame `frameId` of this document, or `null`: one world serves every read of a frame. */
  latestIn(frameId: string): number | null {
    return this.newest.get(frameId) ?? null
  }

  /** `answer`, a `Page.createIsolatedWorld` answer for Erfana's world in frame `frameId` on the top target, with its id recorded. */
  track(frameId: string, answer: Promise<unknown>): Promise<unknown> {
    const epoch = this.epoch
    return answer.then((value) => {
      const id = isRecord(value) ? value.executionContextId : undefined
      if (epoch === this.epoch && typeof id === 'number' && Number.isSafeInteger(id)) {
        this.ids.add(id)
        this.newest.set(frameId, id)
      }
      return value
    })
  }

  /** `sent`, the answer of `method` sent to `sessionKey` – tracked when it creates Erfana's world on the top target. */
  watch(method: string, params: Readonly<Record<string, unknown>>, sessionKey: string, sent: Promise<unknown>): Promise<unknown> {
    const frameId = params.frameId
    const erfanaWorld = method === 'Page.createIsolatedWorld' && sessionKey === TOP_TARGET && params.worldName === ISOLATED_WORLD_NAME
    return erfanaWorld && typeof frameId === 'string' ? this.track(frameId, sent) : sent
  }

  /** An event of the top target (read even while the flood budget has its logs off): its document's contexts went, and with them Erfana's worlds in it. */
  topEvent(method: string, params: unknown): void {
    if (method === 'Runtime.executionContextsCleared') this.clear()
    else if (method === 'Runtime.executionContextDestroyed' && isRecord(params)) this.forget(params.executionContextId)
  }

  /** One context went (`Runtime.executionContextDestroyed`). */
  forget(contextId: unknown): void {
    if (typeof contextId !== 'number' || !this.ids.delete(contextId)) return
    for (const [frameId, id] of this.newest) if (id === contextId) this.newest.delete(frameId)
  }

  /** A new document, or no session: every recorded world goes. */
  clear(): void {
    this.ids.clear()
    this.newest.clear()
    this.epoch += 1
  }
}
