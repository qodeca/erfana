// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { HostFullscreenGrants, type FullscreenGuest } from './hostFullscreen'

const guestOf = (id: number): FullscreenGuest & EventEmitter => Object.assign(new EventEmitter(), { id })

describe('HostFullscreenGrants (engine plan A9, G-18)', () => {
  it('a window may go full screen only while one of its guests is in page full screen', () => {
    const grants = new HostFullscreenGrants()
    const guest = guestOf(11)
    grants.watch(7, guest)
    expect(grants.allows(7)).toBe(false)
    guest.emit('enter-html-full-screen')
    expect(grants.allows(7)).toBe(true)
    guest.emit('leave-html-full-screen')
    expect(grants.allows(7)).toBe(false)
  })

  it('a grant is the window\'s own: another window gains nothing', () => {
    const grants = new HostFullscreenGrants()
    const guest = guestOf(11)
    grants.watch(7, guest)
    guest.emit('enter-html-full-screen')
    expect(grants.allows(8)).toBe(false)
  })

  it('two guests of one window: the grant holds until both left; a guest\'s end takes its part back', () => {
    const grants = new HostFullscreenGrants()
    const a = guestOf(11)
    const b = guestOf(12)
    grants.watch(7, a)
    grants.watch(7, b)
    a.emit('enter-html-full-screen')
    b.emit('enter-html-full-screen')
    a.emit('leave-html-full-screen')
    expect(grants.allows(7)).toBe(true)
    b.emit('destroyed')
    expect(grants.allows(7)).toBe(false)
  })

  it('entering twice and leaving once ends the grant (one page, one full screen)', () => {
    const grants = new HostFullscreenGrants()
    const guest = guestOf(11)
    grants.watch(7, guest)
    guest.emit('enter-html-full-screen')
    guest.emit('enter-html-full-screen')
    guest.emit('leave-html-full-screen')
    expect(grants.allows(7)).toBe(false)
  })
})
