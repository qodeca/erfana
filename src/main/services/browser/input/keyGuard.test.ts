// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockLogger = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { WindowKeyGuard, WindowKeyGuards, type GuardedGuest, type GuardedWindow } from './keyGuard'

const key = (type: string, k: string, mods: { control?: boolean; alt?: boolean; meta?: boolean } = {}) => ({ type, key: k, ...mods })

function setup() {
  const window = new EventEmitter()
  const guest = Object.assign(new EventEmitter(), { id: 2 })
  const guard = new WindowKeyGuard(window as unknown as GuardedWindow)
  const unwatch = guard.watch(guest as unknown as GuardedGuest)
  /** The guest gets `input`: whether the page would see it. */
  const toPage = (input: ReturnType<typeof key>): boolean => {
    const event = { preventDefault: vi.fn() }
    guest.emit('before-input-event', event, input)
    return event.preventDefault.mock.calls.length === 0
  }
  const windowKey = (input: ReturnType<typeof key>): void => {
    window.emit('before-input-event', { preventDefault: vi.fn() }, input)
  }
  return { window, guest, guard, unwatch, toPage, windowKey }
}

describe('WindowKeyGuard (engine plan A4, L10)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts claimed: no key reaches a page before a click, a Tab or Erfana focusing it', () => {
    const { guard, toPage } = setup()
    expect(guard.isClaimed()).toBe(true)
    expect(toPage(key('keyDown', 'a'))).toBe(false)
    expect(toPage(key('keyUp', 'a'))).toBe(false)
  })

  it('a real mouse press in the page releases; a claim drops keys again; the drops are logged at the release', () => {
    const { guard, guest, toPage } = setup()
    toPage(key('keyDown', 'a'))
    toPage(key('keyDown', 'b'))
    guest.emit('before-mouse-event', {}, { type: 'mouseMove' })
    expect(guard.isClaimed()).toBe(true)
    guest.emit('before-mouse-event', {}, { type: 'mouseDown' })
    expect(guard.isClaimed()).toBe(false)
    expect(mockLogger.info).toHaveBeenCalledWith('Browser key guard dropped page keys while Erfana held focus', { dropped: 2, released: 'page click' })
    expect(toPage(key('keyDown', 'a'))).toBe(true)
    guard.claim()
    expect(toPage(key('keyDown', 'a'))).toBe(false)
  })

  it('says at the first dropped key that keys are dropped, once per claim, and whether the page ever had them', () => {
    const { guard, toPage } = setup()
    const line = 'Browser key guard drops the keys of a page'
    toPage(key('keyDown', 'a'))
    toPage(key('keyDown', 'b'))
    expect(mockLogger.info.mock.calls).toEqual([[line, { since: 'start' }]])
    guard.release('app focus')
    mockLogger.info.mockClear()
    guard.claim()
    toPage(key('keyDown', 'c'))
    expect(mockLogger.info.mock.calls).toEqual([[line, { since: 'claim' }]])
  })

  it('Erfana focusing the page releases', () => {
    const { guard, toPage } = setup()
    guard.release('app focus')
    expect(toPage(key('keyDown', 'a'))).toBe(true)
  })

  it('a real Tab in the window, then the page taking focus, releases; a page pulling focus by itself does not', () => {
    const { guard, guest, windowKey } = setup()
    guest.emit('focus')
    expect(guard.isClaimed()).toBe(true)
    windowKey(key('keyDown', 'Tab'))
    windowKey(key('keyDown', 'x'))
    guest.emit('focus')
    expect(guard.isClaimed()).toBe(true)
    windowKey(key('keyDown', 'Tab', { control: true }))
    guest.emit('focus')
    expect(guard.isClaimed()).toBe(true)
    windowKey(key('keyDown', 'Tab'))
    windowKey(key('keyUp', 'Tab'))
    guest.emit('focus')
    expect(guard.isClaimed()).toBe(false)
  })

  it('a claim forgets a Tab pressed before it', () => {
    const { guard, guest, windowKey } = setup()
    windowKey(key('keyDown', 'Tab'))
    guard.claim()
    guest.emit('focus')
    expect(guard.isClaimed()).toBe(true)
  })

  it('unwatch and dispose remove every listener', () => {
    const { guest, window, guard, unwatch } = setup()
    unwatch()
    guard.dispose()
    expect(guest.eventNames()).toEqual([])
    expect(window.eventNames()).toEqual([])
  })

  it('runs before the page\'s other key listeners, even ones added first (the tab\'s key router)', () => {
    const guest = Object.assign(new EventEmitter(), { id: 3 })
    const router = vi.fn()
    guest.on('before-input-event', router)
    new WindowKeyGuard(new EventEmitter() as unknown as GuardedWindow).watch(guest as unknown as GuardedGuest)
    expect(guest.listeners('before-input-event')).toHaveLength(2)
    expect(guest.listeners('before-input-event')[1]).toBe(router)
  })
})

describe('WindowKeyGuards (engine plan A4)', () => {
  it('makes one guard per window at its first page, none for a closed window, and drops it on dispose', () => {
    const guards = new WindowKeyGuards()
    const window = Object.assign(new EventEmitter(), { isDestroyed: () => false })
    const gone = Object.assign(new EventEmitter(), { isDestroyed: () => true })
    const guest = () => Object.assign(new EventEmitter(), { id: 4 }) as unknown as GuardedGuest
    expect(guards.watch(2, gone as unknown as GuardedWindow & { isDestroyed(): boolean }, guest())).toBeNull()
    expect(guards.isClaimed(2)).toBeNull()
    expect(guards.watch(1, window as unknown as GuardedWindow & { isDestroyed(): boolean }, guest())).toBeTypeOf('function')
    expect(guards.watch(1, window as unknown as GuardedWindow & { isDestroyed(): boolean }, guest())).toBeTypeOf('function')
    expect(window.listenerCount('before-input-event')).toBe(1)
    guards.release(1, 'app focus')
    expect(guards.isClaimed(1)).toBe(false)
    guards.claim(1)
    expect(guards.isClaimed(1)).toBe(true)
    guards.dispose(1)
    expect(guards.isClaimed(1)).toBeNull()
    expect(window.listenerCount('before-input-event')).toBe(0)
  })
})
