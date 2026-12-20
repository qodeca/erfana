// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One-use attach tickets for browser-tab `<webview>` guests (engine plan A3; a subset of the
 * attach gate S4, `docs/engine/plan/03-app-migration.md` § 3.4 `AttachTickets`).
 *
 * The flow, per tab:
 *   1. the main window asks `browser-tab:prepareWebview` for a panel; main opens the project
 *      profile and {@link AttachTickets.issue}s a ticket bound to that window and panel;
 *   2. the page host creates `<webview src="about:blank#erfana-ticket=<ticket>">`;
 *   3. `will-attach-webview` on the window {@link AttachTickets.approve}s the ticket once, within
 *      {@link ATTACH_WINDOW_MS}, from the same window only;
 *   4. `did-attach-webview` hands the guest to the approved ticket ({@link AttachTickets.attached}) –
 *      attaches on one window are taken in the order they were approved;
 *   5. `browser-tab:create` with the ticket {@link AttachTickets.take}s the guest for the new tab, once.
 * A guest nobody takes within {@link CLAIM_WINDOW_MS} is closed. Full S4 adds the guest shield,
 * the event strip, the lifetime rules and armed remounts.
 */
import { logger } from '../../LoggingService'

/** The only `src` a browser-tab `<webview>` may carry; the ticket rides in the hash. */
export const WEBVIEW_SRC_PREFIX = 'about:blank#erfana-ticket='
/** How long after issue a ticket may be used to attach. */
export const ATTACH_WINDOW_MS = 5_000
/** How long an attached guest waits for its `browser-tab:create`. */
export const CLAIM_WINDOW_MS = 15_000

const TICKET_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** What a ticket is for: the main window's `webContents` id, its window id, the panel and the tab's profile. */
export interface TicketBinding<P> {
  readonly hostId: number
  readonly windowId: number
  readonly panelId: string
  readonly session: object
  readonly profile: P
}

/** The guest's side: enough to check its session and close it. */
export interface GuestLike {
  readonly session: object
  isDestroyed(): boolean
  close(): void
}

interface Ticket<P, G> {
  readonly binding: TicketBinding<P>
  readonly issuedAt: number
  state: 'issued' | 'approved' | 'attached'
  guest: G | null
  timer: ReturnType<typeof setTimeout> | null
}

export interface AttachTicketsDeps {
  readonly now: () => number
  readonly newId: () => string
  readonly setTimer: (run: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer: (timer: ReturnType<typeof setTimeout>) => void
}

export type Approval<P> = { readonly ok: true; readonly binding: TicketBinding<P> } | { readonly ok: false; readonly reason: string }

export class AttachTickets<P, G extends GuestLike = GuestLike> {
  private readonly tickets = new Map<string, Ticket<P, G>>()
  /** Approved tickets per host `webContents` id, in approval order, waiting for their guest. */
  private readonly approved = new Map<number, string[]>()

  constructor(private readonly deps: AttachTicketsDeps) {}

  /** A new ticket for `binding`. */
  issue(binding: TicketBinding<P>): string {
    const ticket = this.deps.newId()
    this.tickets.set(ticket, { binding, issuedAt: this.deps.now(), state: 'issued', guest: null, timer: null })
    return ticket
  }

  /** `will-attach-webview` on host `hostId` for `src`: the ticket's binding, once, or why not. */
  approve(hostId: number, src: unknown): Approval<P> {
    if (typeof src !== 'string' || !src.startsWith(WEBVIEW_SRC_PREFIX)) return { ok: false, reason: 'src is not a ticket' }
    const id = src.slice(WEBVIEW_SRC_PREFIX.length)
    if (!TICKET_RE.test(id)) return { ok: false, reason: 'malformed ticket' }
    const ticket = this.tickets.get(id)
    if (ticket === undefined) return { ok: false, reason: 'unknown ticket' }
    if (ticket.state !== 'issued') return { ok: false, reason: 'ticket already used' }
    if (ticket.binding.hostId !== hostId) return { ok: false, reason: 'ticket of another window' }
    if (this.deps.now() - ticket.issuedAt > ATTACH_WINDOW_MS) {
      this.tickets.delete(id)
      return { ok: false, reason: 'ticket expired' }
    }
    ticket.state = 'approved'
    const queue = this.approved.get(hostId) ?? []
    queue.push(id)
    this.approved.set(hostId, queue)
    return { ok: true, binding: ticket.binding }
  }

  /** `did-attach-webview` on host `hostId`: the oldest approved ticket takes `guest`; `null` when none waits or the session differs. */
  attached(hostId: number, guest: G): TicketBinding<P> | null {
    const queue = this.approved.get(hostId)
    const id = queue?.shift()
    if (queue !== undefined && queue.length === 0) this.approved.delete(hostId)
    const ticket = id === undefined ? undefined : this.tickets.get(id)
    if (id === undefined || ticket === undefined) return null
    if (guest.session !== ticket.binding.session) {
      this.tickets.delete(id)
      return null
    }
    ticket.state = 'attached'
    ticket.guest = guest
    ticket.timer = this.deps.setTimer(() => {
      if (this.tickets.get(id) !== ticket) return
      this.tickets.delete(id)
      logger.warn('Closed a <webview> guest no browser tab claimed')
      if (!guest.isDestroyed()) guest.close()
    }, CLAIM_WINDOW_MS)
    return ticket.binding
  }

  /** `browser-tab:create` with `ticket`: the attached guest and its binding, once, for the same window and panel. */
  take(ticket: string, hostId: number, panelId: string): { readonly binding: TicketBinding<P>; readonly guest: G } | null {
    const entry = this.tickets.get(ticket)
    if (entry === undefined || entry.state !== 'attached' || entry.guest === null) return null
    if (entry.binding.hostId !== hostId || entry.binding.panelId !== panelId) return null
    this.tickets.delete(ticket)
    if (entry.timer !== null) this.deps.clearTimer(entry.timer)
    if (entry.guest.isDestroyed()) return null
    return { binding: entry.binding, guest: entry.guest }
  }

  /** The window `hostId` is gone: its tickets go, and guests nobody took are closed. */
  revokeHost(hostId: number): void {
    this.approved.delete(hostId)
    for (const [id, ticket] of this.tickets) {
      if (ticket.binding.hostId !== hostId) continue
      this.tickets.delete(id)
      if (ticket.timer !== null) this.deps.clearTimer(ticket.timer)
      if (ticket.guest !== null && !ticket.guest.isDestroyed()) ticket.guest.close()
    }
  }
}
