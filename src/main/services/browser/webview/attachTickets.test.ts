// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { ATTACH_WINDOW_MS, AttachTickets, CLAIM_WINDOW_MS, WEBVIEW_SRC_PREFIX } from './attachTickets'

const ID = '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
const ID2 = '1b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
const session = { name: 'browser' }
const binding = (over: Partial<{ hostId: number; panelId: string }> = {}) => ({ hostId: 7, windowId: 1, panelId: 'browser-panel-1', session, profile: 'p', ...over })
const guest = (ses: object = session) => ({ session: ses, gone: false, isDestroyed() { return this.gone }, close: vi.fn() })

describe('AttachTickets (engine plan A3)', () => {
  let now = 0
  let ids: string[]
  let timers: Array<{ run: () => void; ms: number; cleared: boolean }>
  let tickets: AttachTickets<string, ReturnType<typeof guest>>
  beforeEach(() => {
    now = 1000
    ids = [ID, ID2]
    timers = []
    tickets = new AttachTickets({
      now: () => now,
      newId: () => ids.shift() ?? 'x',
      setTimer: (run, ms) => { const t = { run, ms, cleared: false }; timers.push(t); return t as never },
      clearTimer: (t) => { (t as unknown as { cleared: boolean }).cleared = true }
    })
  })

  it('approves its ticket once, from its window, and hands the guest to create once', () => {
    const ticket = tickets.issue(binding())
    expect(tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)).toMatchObject({ ok: true })
    expect(tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)).toEqual({ ok: false, reason: 'ticket already used' })
    const g = guest()
    expect(tickets.attached(7, g)).toMatchObject({ panelId: 'browser-panel-1' })
    expect(tickets.take(ticket, 7, 'browser-panel-1')?.guest).toBe(g)
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
    expect(timers[0]?.cleared).toBe(true)
  })

  it.each([
    ['a missing src', undefined, 'src is not a ticket'],
    ['another src', 'https://example.com/', 'src is not a ticket'],
    ['a malformed ticket', `${WEBVIEW_SRC_PREFIX}abc`, 'malformed ticket'],
    ['an unknown ticket', `${WEBVIEW_SRC_PREFIX}${ID2}`, 'unknown ticket']
  ])('refuses %s', (_name, src, reason) => {
    tickets.issue(binding())
    expect(tickets.approve(7, src)).toEqual({ ok: false, reason })
  })

  it('refuses a ticket from another window, and an expired one', () => {
    const ticket = tickets.issue(binding())
    expect(tickets.approve(8, `${WEBVIEW_SRC_PREFIX}${ticket}`)).toEqual({ ok: false, reason: 'ticket of another window' })
    now += ATTACH_WINDOW_MS + 1
    expect(tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)).toEqual({ ok: false, reason: 'ticket expired' })
  })

  it('gives no guest without an approval, or of another session', () => {
    expect(tickets.attached(7, guest())).toBeNull()
    const ticket = tickets.issue(binding())
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)
    expect(tickets.attached(7, guest({ other: true }))).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })

  it('take needs the same window and panel', () => {
    const ticket = tickets.issue(binding())
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)
    tickets.attached(7, guest())
    expect(tickets.take(ticket, 8, 'browser-panel-1')).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-2')).toBeNull()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).not.toBeNull()
  })

  it('closes a guest nobody takes within the claim window', () => {
    const ticket = tickets.issue(binding())
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)
    const g = guest()
    tickets.attached(7, g)
    expect(timers[0]?.ms).toBe(CLAIM_WINDOW_MS)
    timers[0]?.run()
    expect(g.close).toHaveBeenCalledOnce()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })

  it('matches attaches to approvals in order, per window', () => {
    const a = tickets.issue(binding())
    const b = tickets.issue(binding({ panelId: 'browser-panel-2' }))
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${a}`)
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${b}`)
    expect(tickets.attached(7, guest())?.panelId).toBe('browser-panel-1')
    expect(tickets.attached(7, guest())?.panelId).toBe('browser-panel-2')
  })

  it('revoking a window drops its tickets and closes its unclaimed guests', () => {
    const ticket = tickets.issue(binding())
    tickets.approve(7, `${WEBVIEW_SRC_PREFIX}${ticket}`)
    const g = guest()
    tickets.attached(7, g)
    tickets.revokeHost(7)
    expect(g.close).toHaveBeenCalledOnce()
    expect(tickets.take(ticket, 7, 'browser-panel-1')).toBeNull()
  })
})
