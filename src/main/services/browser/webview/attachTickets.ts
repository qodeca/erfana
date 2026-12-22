// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One-use attach tickets for browser-tab `<webview>` guests (engine plan A3; a subset of the
 * attach gate S4, `docs/engine/plan/03-app-migration.md` § 3.4 `AttachTickets`).
 *
 * The flow, per tab:
 *   1. the main window asks `browser-tab:prepareWebview` for a panel; main opens the project
 *      profile and {@link AttachTickets.issue}s a ticket bound to that window and panel, which
 *      expires unused after {@link ATTACH_WINDOW_MS};
 *   2. the page host creates `<webview src="about:blank#erfana-ticket=<ticket>">`;
 *   3. `will-attach-webview` on the window {@link AttachTickets.approve}s the ticket once, from the
 *      same window only, and arms it for the guest Electron creates next;
 *   4. Electron creates that guest synchronously, inside the same call (`createGuest` in Electron's
 *      `lib/browser/guest-view-manager.ts`), so its `web-contents-created` turn binds the guest to
 *      the armed ticket by identity ({@link AttachTickets.created}); {@link AttachTickets.disarm} on
 *      the next turn drops an arm no guest used (a creation that failed);
 *   5. `did-attach-webview` finds the ticket by the guest's id ({@link AttachTickets.attached});
 *   6. `browser-tab:create` with the ticket {@link AttachTickets.take}s the guest for the new tab, once.
 * A guest nobody takes within {@link CLAIM_WINDOW_MS} of its attach is closed. The window starts at the attach,
 * not at the creation: on the own engine a guest attaches only once its window is visible (E14, measured on
 * Linux and Windows – stock Electron 44 attaches a hidden window's guest at once), so a tab opened while
 * Erfana is hidden, minimized or covered waits for the attach as long as the window stays hidden. Until
 * then the guest is bound to its window like any other: {@link AttachTickets.closeHost} closes it when the
 * window reloads, navigates, loses its renderer or closes, and {@link AttachTickets.forget} drops it when
 * it is destroyed.
 *
 * Engine plan S4 adds the window's live guests (lifetime L9: {@link AttachTickets.closeHost} closes them
 * all when the window reloads, navigates or its renderer dies) and armed remounts (L11: a guest may
 * attach a second time only once main armed it, {@link AttachTickets.armRemount}).
 */
import { logger } from '../../LoggingService'

/** The only `src` a browser-tab `<webview>` may carry; the ticket rides in the hash. */
export const WEBVIEW_SRC_PREFIX = 'about:blank#erfana-ticket='
/** How long after issue a ticket may be used to attach. */
export const ATTACH_WINDOW_MS = 5_000
/** How long an attached guest waits for its `browser-tab:create`, counted from its attach. */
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

/** The guest's side: enough to identify it, check its session and close it. */
export interface GuestLike {
  readonly id: number
  readonly session: object
  isDestroyed(): boolean
  close(): void
}

interface Ticket<P, G> {
  readonly binding: TicketBinding<P>
  state: 'issued' | 'approved' | 'created' | 'attached'
  guest: G | null
  /** Undo the guard's hold on the guest (`attachGuard.holdGuest`), run when a tab takes it. */
  release: (() => void) | null
  timer: ReturnType<typeof setTimeout>
}

export interface AttachTicketsDeps {
  readonly newId: () => string
  readonly setTimer: (run: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer: (timer: ReturnType<typeof setTimeout>) => void
}

export type Approval<P> = { readonly ok: true; readonly binding: TicketBinding<P> } | { readonly ok: false; readonly reason: string }

export class AttachTickets<P, G extends GuestLike = GuestLike> {
  private readonly tickets = new Map<string, Ticket<P, G>>()
  /** The ticket the next created guest belongs to: set by `approve`, used by `created`, dropped by `disarm`. */
  private armed: string | null = null
  /** Ticket per guest `webContents` id, from its creation until a tab takes it. */
  private readonly byGuest = new Map<number, string>()
  /** Every guest attached through a ticket, per window, until it is destroyed (L9). */
  private readonly live = new Map<number, Set<G>>()
  /** Armed remounts: guest id → its window and the timer that disarms it (L11). */
  private readonly remounts = new Map<number, { readonly hostId: number; readonly timer: ReturnType<typeof setTimeout> }>()

  constructor(private readonly deps: AttachTicketsDeps) {}

  /** A new ticket for `binding`; it expires unless a guest is created for it within {@link ATTACH_WINDOW_MS}. */
  issue(binding: TicketBinding<P>): string {
    const id = this.deps.newId()
    const timer = this.deps.setTimer(() => {
      const ticket = this.tickets.get(id)
      if (ticket?.state !== 'issued' && ticket?.state !== 'approved') return
      this.tickets.delete(id)
      if (this.armed === id) this.armed = null
    }, ATTACH_WINDOW_MS)
    this.tickets.set(id, { binding, state: 'issued', guest: null, release: null, timer })
    return id
  }

  /** `will-attach-webview` on host `hostId` for `src`: the ticket's binding, once, or why not. Arms the ticket for the next guest. */
  approve(hostId: number, src: unknown): Approval<P> {
    if (typeof src !== 'string' || !src.startsWith(WEBVIEW_SRC_PREFIX)) return { ok: false, reason: 'src is not a ticket' }
    const id = src.slice(WEBVIEW_SRC_PREFIX.length)
    if (!TICKET_RE.test(id)) return { ok: false, reason: 'malformed ticket' }
    const ticket = this.tickets.get(id)
    if (ticket === undefined) return { ok: false, reason: 'unknown or expired ticket' }
    if (ticket.state !== 'issued') return { ok: false, reason: 'ticket already used' }
    if (ticket.binding.hostId !== hostId) return { ok: false, reason: 'ticket of another window' }
    ticket.state = 'approved'
    this.armed = id
    return { ok: true, binding: ticket.binding }
  }

  /** The next turn after an approval: an arm no guest used is dropped (its ticket stays used and expires). */
  disarm(): void {
    this.armed = null
  }

  /**
   * A `<webview>` guest was created: it belongs to the armed ticket, by identity. Returns the binding,
   * or `null` when nothing is armed or the session differs. `release` runs when a tab takes the guest.
   * No timer runs until the attach (E14): the guest waits for its window to be visible.
   */
  created(guest: G, release: () => void): TicketBinding<P> | null {
    const id = this.armed
    this.armed = null
    const ticket = id === null ? undefined : this.tickets.get(id)
    if (id === null || ticket === undefined || ticket.state !== 'approved') return null
    if (guest.session !== ticket.binding.session) {
      this.drop(id, ticket)
      return null
    }
    this.deps.clearTimer(ticket.timer)
    ticket.state = 'created'
    ticket.guest = guest
    ticket.release = release
    this.byGuest.set(guest.id, id)
    return ticket.binding
  }

  /** `did-attach-webview` on host `hostId`: the binding of the ticket `guest` was created for; `null` for any other guest or host. */
  attached(hostId: number, guest: G): TicketBinding<P> | null {
    const id = this.byGuest.get(guest.id)
    const ticket = id === undefined ? undefined : this.tickets.get(id)
    if (id === undefined || ticket === undefined || ticket.state !== 'created' || ticket.guest !== guest || ticket.binding.hostId !== hostId) return null
    ticket.state = 'attached'
    ticket.timer = this.deps.setTimer(() => {
      if (this.tickets.get(id) !== ticket) return
      this.drop(id, ticket)
      logger.warn('Closed a <webview> guest no browser tab claimed')
      if (!guest.isDestroyed()) guest.close()
    }, CLAIM_WINDOW_MS)
    const guests = this.live.get(hostId) ?? new Set<G>()
    guests.add(guest)
    this.live.set(hostId, guests)
    return ticket.binding
  }

  /** `guest` is gone: it leaves its window's live guests, its ticket and any armed remount. */
  forget(guest: G): void {
    const id = this.byGuest.get(guest.id)
    const ticket = id === undefined ? undefined : this.tickets.get(id)
    if (id !== undefined && ticket !== undefined) this.drop(id, ticket)
    for (const [hostId, guests] of this.live) {
      if (guests.delete(guest) && guests.size === 0) this.live.delete(hostId)
    }
    this.disarmRemount(guest.id)
  }

  /**
   * Arm one remount of the live guest `guestId` in window `hostId`: its next attach is let through, once,
   * within {@link ATTACH_WINDOW_MS}. `false` when that window holds no such guest – a window arms only
   * its own guests (the accepted residual of `04-security.md` § 0 S-X8).
   */
  armRemount(hostId: number, guestId: number): boolean {
    const guest = [...(this.live.get(hostId) ?? [])].find((g) => g.id === guestId)
    if (guest === undefined || guest.isDestroyed()) return false
    this.disarmRemount(guestId)
    const timer = this.deps.setTimer(() => this.remounts.delete(guestId), ATTACH_WINDOW_MS)
    this.remounts.set(guestId, { hostId, timer })
    return true
  }

  /** A guest attached again: whether a remount was armed for it (the arm is spent either way). */
  takeRemount(guestId: number): boolean {
    const armed = this.remounts.has(guestId)
    this.disarmRemount(guestId)
    return armed
  }

  private disarmRemount(guestId: number): void {
    const armed = this.remounts.get(guestId)
    if (armed === undefined) return
    this.deps.clearTimer(armed.timer)
    this.remounts.delete(guestId)
  }

  /** `browser-tab:create` with `ticket`: the attached guest and its binding, once, for the same window and panel. */
  take(ticket: string, hostId: number, panelId: string): { readonly binding: TicketBinding<P>; readonly guest: G } | null {
    const entry = this.tickets.get(ticket)
    if (entry === undefined || entry.state !== 'attached' || entry.guest === null) return null
    if (entry.binding.hostId !== hostId || entry.binding.panelId !== panelId) return null
    this.drop(ticket, entry)
    if (entry.guest.isDestroyed()) return null
    entry.release?.()
    return { binding: entry.binding, guest: entry.guest }
  }

  /**
   * The window `hostId` reloaded, navigated, lost its renderer or is gone (L9): its tickets are revoked
   * and every guest it held is closed, taken by a tab or not. Returns how many guests were closed.
   */
  closeHost(hostId: number): number {
    const guests = new Set<G>(this.live.get(hostId) ?? [])
    this.live.delete(hostId)
    for (const [id, ticket] of this.tickets) {
      if (ticket.binding.hostId !== hostId) continue
      this.drop(id, ticket)
      if (ticket.guest !== null) guests.add(ticket.guest)
    }
    for (const [guestId, armed] of this.remounts) if (armed.hostId === hostId) this.disarmRemount(guestId)
    let closed = 0
    for (const guest of guests) {
      if (guest.isDestroyed()) continue
      guest.close()
      closed += 1
    }
    return closed
  }

  private drop(id: string, ticket: Ticket<P, G>): void {
    this.tickets.delete(id)
    this.deps.clearTimer(ticket.timer)
    if (ticket.guest !== null) this.byGuest.delete(ticket.guest.id)
    if (this.armed === id) this.armed = null
  }
}
