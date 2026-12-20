// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The minimal `<webview>` attach guard of engine plan A3 – a subset of the attach gate S4
 * (`docs/engine/plan/03-app-migration.md` § 3.4: L1 ticket, L2 `src`, L3 preferences by name,
 * L4 main-kind host, L5 registry slot). It runs app-wide: every `webContents` refuses an attach
 * unless all of these hold, and every refusal is logged.
 *
 *  - the host is a main-kind app window (`appWebContents`);
 *  - its `src` is a ticket issued for that window, not used, not expired (`attachTickets`);
 *  - then nothing the element asked for survives: every preference key is deleted and the frozen
 *    browser literal is written by name, with the tab's session, `plugins: false` and no preload;
 *    `partition`, the user agent and the referrer go; `src` becomes plain `about:blank`, so the
 *    ticket never reaches the page or its history.
 *
 * The guest's own `web-contents-created` turn is let through by one registry expectation
 * (`browserSessionRegistry.expectWebview`), withdrawn on the next turn whether used or not.
 * Not here yet (S4): the guest shield, the event strip, the lifetime rules, armed remounts.
 */
import { logger } from '../../LoggingService'
import { buildBrowserWebPreferences } from '../browserWebPreferences'
import type { AttachTickets, GuestLike } from './attachTickets'
import type { Session } from 'electron'

/** What the guard needs of a `webContents`. */
export interface GuardedContents {
  readonly id: number
  on(event: 'will-attach-webview', listener: (event: { preventDefault(): void }, webPreferences: Record<string, unknown>, params: Record<string, unknown>) => void): unknown
  on(event: 'did-attach-webview', listener: (event: unknown, guest: GuestLike) => void): unknown
  once(event: 'destroyed', listener: () => void): unknown
}

export interface AttachGuardDeps<P> {
  readonly tickets: AttachTickets<P>
  /** Whether `contents` is a main-kind app window's `webContents`. */
  readonly isMainHost: (contents: GuardedContents) => boolean
  readonly expectWebview: (session: object) => () => void
  readonly platform: NodeJS.Platform
  /** The next turn (`setImmediate`): a refusal or a withdraw never runs inside Electron's callback. */
  readonly defer: (run: () => void) => void
}

/** Replace `prefs` with the frozen browser literal for `session`, key by key (the element's keys are deleted, never merged). */
export function writeGuestPreferences(prefs: Record<string, unknown>, session: object, platform: NodeJS.Platform): void {
  for (const key of Object.keys(prefs)) delete prefs[key]
  Object.assign(prefs, buildBrowserWebPreferences(session as Session, platform), { plugins: false })
}

/** `will-attach-webview` on `host`: approve and rewrite, or refuse (logged). */
export function onWillAttach<P>(deps: AttachGuardDeps<P>, host: GuardedContents, event: { preventDefault(): void }, prefs: Record<string, unknown>, params: Record<string, unknown>): boolean {
  const refuse = (reason: string): false => {
    event.preventDefault()
    logger.warn('Refused a <webview> attach', { reason, hostId: host.id })
    return false
  }
  if (!deps.isMainHost(host)) return refuse('not a main window')
  const approval = deps.tickets.approve(host.id, params.src)
  if (!approval.ok) return refuse(approval.reason)
  writeGuestPreferences(prefs, approval.binding.session, deps.platform)
  params.src = 'about:blank'
  delete params.partition
  delete params.useragent
  delete params.httpreferrer
  const withdraw = deps.expectWebview(approval.binding.session)
  deps.defer(withdraw)
  return true
}

/** `did-attach-webview` on `host`: the guest goes to its ticket, or is closed (logged). */
export function onDidAttach<P>(deps: AttachGuardDeps<P>, host: GuardedContents, guest: GuestLike): boolean {
  if (deps.tickets.attached(host.id, guest) !== null) return true
  logger.error('Closed a <webview> guest that attached outside the guard', undefined, { hostId: host.id })
  deps.defer(() => {
    if (!guest.isDestroyed()) guest.close()
  })
  return false
}

/** Guard every `webContents` the app creates from now on (call before the first window). */
export function installWebviewAttachGuard<P>(app: { on(event: 'web-contents-created', listener: (event: unknown, contents: GuardedContents) => void): unknown }, deps: AttachGuardDeps<P>): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, prefs, params) => {
      onWillAttach(deps, contents, event, prefs, params)
    })
    contents.on('did-attach-webview', (_e, guest) => {
      onDidAttach(deps, contents, guest)
    })
    const id = contents.id
    contents.once('destroyed', () => deps.tickets.revokeHost(id))
  })
}
