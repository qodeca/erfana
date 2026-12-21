// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether this engine draws Select mode's persistent outlines (engine plan S5;
 * `docs/engine/plan/04-security.md` § 4.7). The outline patch (fix 4) is droppable,
 * so the answer is read at run time, once per CDP session: the pinned
 * `Overlay.clearPersistentOutlines` with no parameters – it changes nothing when
 * no outline is set – and no other probe method (025-NFR-001 forbids arbitrary
 * methods). The command goes through {@link OutlineProbeSession.send}, so the
 * allow-list and the pick-mode rule apply: ask while pick mode is on.
 *
 * - answered ⇒ `present`: draw with the outline;
 * - "method not found" (JSON-RPC `-32601`) ⇒ `missing`: keep the in-page mark
 *   (025-FR-054, the ADR 0007 exception), for the life of the session;
 * - anything else (a detached target, a closed page) ⇒ `unknown`: the in-page mark
 *   this time, and the next call asks again.
 *
 * Electron's `debugger.sendCommand` rejects with the protocol message only and
 * drops the code (`shell/browser/api/electron_api_debugger.cc`), so `-32601` is
 * also recognised by Chromium's text for it, `'<method>' wasn't found`
 * (`third_party/inspector_protocol/crdtp/dispatch.cc`).
 * `browser-outline-support.e2e.ts` checks that text on the shipped engine.
 */
import { logger } from '../../LoggingService'
import { CdpRefusedError } from './cdpAllowList'

/** The one command the check sends. */
export const OUTLINE_PROBE_METHOD = 'Overlay.clearPersistentOutlines'

/** JSON-RPC "method not found": Chromium's answer to a command it does not have. */
export const METHOD_NOT_FOUND_CODE = -32601

export type OutlineSupport = 'present' | 'missing' | 'unknown'

/** What the check needs of a CDP session (`BrowserCdpSession`). */
export interface OutlineProbeSession {
  send(method: string, params?: unknown, sessionKey?: string): Promise<unknown>
}

/** Whether `error` is Chromium's "method not found" for `method`: by code, or by its exact text when Electron dropped the code. */
export function isMethodNotFound(error: unknown, method: string): boolean {
  if (typeof error !== 'object' || error === null) return false
  if ((error as { code?: unknown }).code === METHOD_NOT_FOUND_CODE) return true
  return error instanceof Error && error.message === `'${method}' wasn't found`
}

const answers = new WeakMap<OutlineProbeSession, Promise<OutlineSupport>>()

async function ask(session: OutlineProbeSession): Promise<OutlineSupport> {
  try {
    await session.send(OUTLINE_PROBE_METHOD)
    return 'present'
  } catch (error) {
    // A refusal is Erfana's own mistake (pick mode off), never a missing patch: let the caller see it.
    if (error instanceof CdpRefusedError) throw error
    if (isMethodNotFound(error, OUTLINE_PROBE_METHOD)) {
      logger.info('Browser CDP: no persistent outline in this engine; Select mode keeps the in-page mark')
      return 'missing'
    }
    logger.debug('Browser CDP: the persistent outline check failed', { error: String(error) })
    return 'unknown'
  }
}

/**
 * Whether `session`'s engine has the persistent outline. Calls made while one check is
 * in flight share it; `present` and `missing` are kept for the session, `unknown` and a
 * refusal are not.
 *
 * @throws CdpRefusedError (as a rejection) when the allow-list or the pick-mode rule refuses the check
 */
export function persistentOutlineSupport(session: OutlineProbeSession): Promise<OutlineSupport> {
  const known = answers.get(session)
  if (known !== undefined) return known
  const answer = ask(session)
  answers.set(session, answer)
  const forget = (): void => {
    if (answers.get(session) === answer) answers.delete(session)
  }
  answer.then((support) => {
    if (support === 'unknown') forget()
  }, forget)
  return answer
}
