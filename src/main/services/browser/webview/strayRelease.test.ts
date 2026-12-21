// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { handStrayReleasesToWindow, type StrayGuest, type StrayHost, type StrayMouseInput } from './strayRelease'

vi.mock('electron', () => ({ screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) } }))

function setup(zoom = 1): { guest: EventEmitter; host: StrayHost; sent: unknown[]; mouse: (input: StrayMouseInput) => boolean; undo: () => void } {
  const guest = new EventEmitter()
  const sent: unknown[] = []
  const host: StrayHost = {
    isDestroyed: () => false,
    getContentBounds: () => ({ x: 100, y: 50 }),
    webContents: { isDestroyed: () => false, getZoomFactor: () => zoom, sendInputEvent: (input) => void sent.push(input) }
  }
  const undo = handStrayReleasesToWindow(guest as unknown as StrayGuest, host, () => ({ x: 400, y: 300 }))
  const mouse = (input: StrayMouseInput): boolean => {
    let prevented = false
    guest.emit('before-mouse-event', { preventDefault: () => (prevented = true) }, input)
    return prevented
  }
  return { guest, host, sent, mouse, undo }
}

describe('handStrayReleasesToWindow (engine plan A10)', () => {
  it('gives a release the page saw no press for to the window, at the same screen point, and keeps it from the page', () => {
    const { sent, mouse } = setup()
    expect(mouse({ type: 'mouseMove', globalX: 600, globalY: 400 })).toBe(false)
    expect(mouse({ type: 'mouseUp', button: 'left', globalX: 600, globalY: 400 })).toBe(true)
    expect(sent).toEqual([{ type: 'mouseUp', x: 500, y: 350, button: 'left', clickCount: 1 }])
  })

  it('leaves the page its own press and release', () => {
    const { sent, mouse } = setup()
    expect(mouse({ type: 'mouseDown', button: 'left', globalX: 600, globalY: 400 })).toBe(false)
    expect(mouse({ type: 'mouseUp', button: 'left', globalX: 610, globalY: 400 })).toBe(false)
    expect(sent).toEqual([])
    // The next release with no press of its own is stray again.
    expect(mouse({ type: 'mouseUp', button: 'left', globalX: 610, globalY: 400 })).toBe(true)
  })

  it('reads the pointer when the event has no screen point, and divides by the window zoom', () => {
    const { sent, mouse } = setup(2)
    mouse({ type: 'mouseUp', button: 'right' })
    expect(sent).toEqual([{ type: 'mouseUp', x: 150, y: 125, button: 'right', clickCount: 1 }])
  })

  it('stops at the undo', () => {
    const { guest, sent, mouse, undo } = setup()
    undo()
    expect(guest.listenerCount('before-mouse-event')).toBe(0)
    expect(mouse({ type: 'mouseUp', button: 'left', globalX: 600, globalY: 400 })).toBe(false)
    expect(sent).toEqual([])
  })
})
