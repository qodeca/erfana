// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { ATTACH_WINDOW_MS, AttachTickets, CLAIM_WINDOW_MS, WEBVIEW_SRC_PREFIX } from './attachTickets'

const ID = '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
const ID2 = '1b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
const session = { name: 'browser' }
const binding = (over: Partial<{ hostId: number; panelId: string }> = {}) => ({ hostId: 7, windowId: 1, panelId: 'browser-panel-1', session, profile: 'p', ...over })
let nextGuestId = 100
const guest = (ses: object = session) => ({ id: nextGuestId++, session: ses, gone: false, isDestroyed() { return this.gone }, close: vi.fn() })
type G = ReturnType<typeof guest>

describe('AttachTickets (engine plan A3)', () => {
  let ids: string[]
  let timers: Array<{ run: () => void; ms: number; cleared: boolean }>
  let tickets: AttachTickets<string, G>
  const src = (ticket: string): string => `${WEBVIEW_SRC_PREFIX}${ticket}`
  /** will-attach, the guest's creation in the same call, then did-attach – as Electron runs them. */
  const attach = (ticket: string, g: G = guest(), release = vi.fn()): G => {
    expect(tickets.approve(7, src(ticket))).toMatchObject({ ok: true })
    expect(tickets.created(g, release)).not.toBeNull()
    expect(tickets.attached(7, g)).not.toBeNull()
    return g
  }
  beforeEach(() => {
    ids = [ID, ID2]
    timers = []
    tickets = new AttachTickets({
      newId: () => ids.shift() ?? 'x',
      setTimer: (run, ms) => { const t = { run, ms, cleared: false }; timers.push(t); return t as never },
      clearTimer: (t) => { (t as unknown as { cleared: boolean }).cleared = true }
    })
  })

  it('approves its ticket once, from its window, and hands the guest to create once, releasing the hold', () => {
    const ticket = tickets.issue(binding())
    const release = vi.fn()
    const g = attach(ticket, guest(), release)
    expect(tickets.approve(7, src(ticket))).toEqual({ ok: false, reason: 'ticket already used' })
    expect(release).not.toHaveBeenCalled()
    expect(tickets.take(ticket, 7, 'browser-panel-1')?.guest).toBe(g)
    expect(release).toHaveBeenCalledOnce()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
    expect(timers.every((t) => t.cleared)).toBe(true)
  })

  it.each([
    ['a missing src', undefined, 'src is not a ticket'],
    ['another src', 'https://example.com/', 'src is not a ticket'],
    ['a malformed ticket', `${WEBVIEW_SRC_PREFIX}abc`, 'malformed ticket'],
    ['an unknown ticket', `${WEBVIEW_SRC_PREFIX}${ID2}`, 'unknown or expired ticket']
  ])('refuses %s', (_name, value, reason) => {
    tickets.issue(binding())
    expect(tickets.approve(7, value)).toEqual({ ok: false, reason })
  })

  it('refuses a ticket from another window', () => {
    const ticket = tickets.issue(binding())
    expect(tickets.approve(8, src(ticket))).toEqual({ ok: false, reason: 'ticket of another window' })
  })

  it('an issued or approved ticket expires after the attach window; a created guest stops that clock', () => {
    const issued = tickets.issue(binding())
    expect(timers[0]?.ms).toBe(ATTACH_WINDOW_MS)
    timers[0]?.run()
    expect(tickets.approve(7, src(issued))).toEqual({ ok: false, reason: 'unknown or expired ticket' })
    const approved = tickets.issue(binding())
    tickets.approve(7, src(approved))
    timers[1]?.run()
    expect(tickets.created(guest(), vi.fn())).toBeNull()
  })

  it('approval without did-attach, then a second attach gets the right ticket', () => {
    const a = tickets.issue(binding())
    const b = tickets.issue(binding({ panelId: 'browser-panel-2' }))
    expect(tickets.approve(7, src(a))).toMatchObject({ ok: true })
    tickets.disarm() // the guest for `a` was never created
    expect(tickets.approve(7, src(b))).toMatchObject({ ok: true })
    const g = guest()
    expect(tickets.created(g, vi.fn())?.panelId).toBe('browser-panel-2')
    expect(tickets.attached(7, g)?.panelId).toBe('browser-panel-2')
    expect(tickets.take(b, 7, 'browser-panel-2')?.guest).toBe(g)
    expect(tickets.take(a, 7, 'browser-panel-1')).toBeNull()
  })

  it('binds by identity: did-attach of a guest that was not created for a ticket, or on another window, gets nothing', () => {
    const ticket = tickets.issue(binding())
    tickets.approve(7, src(ticket))
    const g = guest()
    tickets.created(g, vi.fn())
    expect(tickets.attached(7, guest())).toBeNull()
    expect(tickets.attached(8, g)).toBeNull()
    expect(tickets.attached(7, g)?.panelId).toBe('browser-panel-1')
  })

  it('gives no guest without an approval, or of another session', () => {
    expect(tickets.created(guest(), vi.fn())).toBeNull()
    const ticket = tickets.issue(binding())
    tickets.approve(7, src(ticket))
    expect(tickets.created(guest({ other: true }), vi.fn())).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })

  it('take needs an attached guest, the same window and panel', () => {
    const ticket = tickets.issue(binding())
    tickets.approve(7, src(ticket))
    const g = guest()
    tickets.created(g, vi.fn())
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
    tickets.attached(7, g)
    expect(tickets.take(ticket, 8, 'browser-panel-1')).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-2')).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).not.toBeNull()
  })

  it('a destroyed guest is not handed out', () => {
    const ticket = tickets.issue(binding())
    const g = attach(ticket)
    g.gone = true
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })

  it('closes a guest nobody takes within the claim window', () => {
    const ticket = tickets.issue(binding())
    const g = attach(ticket)
    const claim = timers.find((t) => t.ms === CLAIM_WINDOW_MS)
    expect(claim).toBeDefined()
    claim?.run()
    expect(g.close).toHaveBeenCalledOnce()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })

  it('E14: a guest that waits for its attach (window hidden) is never closed by the claim window; the window starts at the attach', () => {
    const ticket = tickets.issue(binding())
    const g = guest()
    expect(tickets.approve(7, src(ticket))).toMatchObject({ ok: true })
    expect(tickets.created(g, vi.fn())).not.toBeNull()
    // Hidden for any length of time: every timer so far (the issue window) runs out.
    for (const t of timers.filter((x) => !x.cleared)) t.run()
    expect(timers.some((t) => t.ms === CLAIM_WINDOW_MS)).toBe(false)
    expect(g.close).not.toHaveBeenCalled()
    // Shown: the guest attaches, the claim window starts now, and the tab takes it.
    expect(tickets.attached(7, g)).not.toBeNull()
    expect(timers.filter((t) => t.ms === CLAIM_WINDOW_MS && !t.cleared)).toHaveLength(1)
    expect(tickets.take(ticket, 7, 'browser-panel-1')?.guest).toBe(g)
    expect(g.close).not.toHaveBeenCalled()
    expect(timers.every((t) => t.cleared)).toBe(true)
  })

  it('E14: a guest that never attaches is still closed when its window revokes, and dropped when destroyed', () => {
    const ticket = tickets.issue(binding())
    const g = guest()
    expect(tickets.approve(7, src(ticket))).toMatchObject({ ok: true })
    expect(tickets.created(g, vi.fn())).not.toBeNull()
    expect(tickets.closeHost(7)).toBe(1)
    expect(g.close).toHaveBeenCalledOnce()
    expect(tickets.attached(7, g)).toBeNull()

    const ticket2 = tickets.issue(binding())
    const g2 = guest()
    expect(tickets.approve(7, src(ticket2))).toMatchObject({ ok: true })
    expect(tickets.created(g2, vi.fn())).not.toBeNull()
    g2.gone = true
    tickets.forget(g2)
    expect(tickets.attached(7, g2)).toBeNull()
    expect(tickets.take(ticket2, 7, 'browser-panel-1')).toBeNull()
  })

  it('closing a window revokes its tickets and closes every guest it held, taken or not; other windows keep theirs', () => {
    ids = [ID, ID2, '2b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4', '3b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4']
    const taken = tickets.issue(binding())
    const takenGuest = attach(taken)
    expect(tickets.take(taken, 7, 'browser-panel-1')).not.toBeNull()
    const waiting = tickets.issue(binding({ panelId: 'browser-panel-2' }))
    const waitingGuest = attach(waiting)
    const unused = tickets.issue(binding({ panelId: 'browser-panel-3' }))
    const other = tickets.issue(binding({ hostId: 9 }))
    expect(tickets.closeHost(7)).toBe(2)
    expect(takenGuest.close).toHaveBeenCalledOnce()
    expect(waitingGuest.close).toHaveBeenCalledOnce()
    expect(tickets.take(waiting, 7, 'browser-panel-2')).toBeNull()
    expect(tickets.approve(7, src(unused))).toEqual({ ok: false, reason: 'unknown or expired ticket' })
    expect(tickets.approve(9, src(other))).toMatchObject({ ok: true })
    expect(tickets.closeHost(7)).toBe(0)
  })

  it('a remount is armed only for a live guest of the same window, once, and expires', () => {
    const ticket = tickets.issue(binding())
    const g = attach(ticket)
    expect(tickets.armRemount(8, g.id)).toBe(false)
    expect(tickets.armRemount(7, 999)).toBe(false)
    expect(tickets.takeRemount(g.id)).toBe(false)
    expect(tickets.armRemount(7, g.id)).toBe(true)
    expect(tickets.takeRemount(g.id)).toBe(true)
    expect(tickets.takeRemount(g.id)).toBe(false)
    expect(tickets.armRemount(7, g.id)).toBe(true)
    timers.filter((t) => t.ms === ATTACH_WINDOW_MS && !t.cleared).at(-1)?.run()
    expect(tickets.takeRemount(g.id)).toBe(false)
    expect(tickets.armRemount(7, g.id)).toBe(true)
    tickets.forget(g)
    expect(tickets.takeRemount(g.id)).toBe(false)
    expect(tickets.armRemount(7, g.id)).toBe(false)
    g.gone = true
    expect(tickets.armRemount(7, g.id)).toBe(false)
  })

  it('closing a window spends its armed remounts', () => {
    const ticket = tickets.issue(binding())
    const g = attach(ticket)
    tickets.armRemount(7, g.id)
    tickets.closeHost(7)
    expect(tickets.takeRemount(g.id)).toBe(false)
  })
})
