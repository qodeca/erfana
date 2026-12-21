// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { pageInClip, WebviewSurface } from './WebviewSurface'
import { DEVICE_PROFILES } from '../../../../shared/browser/deviceProfiles'
import { placePageView } from '../page/widthPresetLayout'
import type { WebContents } from 'electron'

const rect = (y: number) => ({ x: 10, y, width: 300, height: 200 })

describe('WebviewSurface (engine plans A3, A5)', () => {
  const host = { isDestroyed: () => false, getContentBounds: () => ({ width: 1000, height: 800 }), webContents: { getZoomFactor: () => 1 } }
  const contents = { id: 3 } as unknown as WebContents
  let events: { onShown: Mock<(shown: boolean) => void>; onPageMoved: Mock<() => void>; onPlacement: Mock<(fit: unknown) => void> }
  let surface: WebviewSurface
  beforeEach(() => {
    events = { onShown: vi.fn<(shown: boolean) => void>(), onPageMoved: vi.fn<() => void>(), onPlacement: vi.fn<(fit: unknown) => void>() }
    surface = new WebviewSurface(host, contents, events)
  })

  it('is the webview engine around the guest, and builds without calling its events', () => {
    expect(surface.engine).toBe('webview')
    expect(surface.contents).toBe(contents)
    expect(events.onShown).not.toHaveBeenCalled()
  })

  it('tracks where the renderer placed the page and whether it shows; drops a stale push', () => {
    const listener = vi.fn()
    surface.watchPlacement(listener)
    expect(surface.push({ bounds: rect(20), clip: rect(20) }, 1, true)).toBe(true)
    expect(surface.isAttached()).toBe(true)
    expect(surface.placement()?.view).toEqual(rect(20))
    expect(events.onShown).toHaveBeenLastCalledWith(true)
    expect(surface.push({ bounds: rect(50), clip: rect(50) }, 1, true)).toBeNull()
    expect(surface.push({ bounds: rect(40), clip: rect(40) }, 2, true)).toBe(true)
    expect(events.onPageMoved).toHaveBeenCalledOnce()
    expect(surface.push({ bounds: rect(40), clip: rect(40) }, 3, false)).toBe(false)
    expect(surface.isAttached()).toBe(false)
    expect(surface.placement()).toBeNull()
    expect(events.onShown).toHaveBeenLastCalledWith(false)
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('holdOut keeps the page out until the last release, then re-applies the last push', () => {
    surface.push({ bounds: rect(20), clip: rect(20) }, 1, true)
    const a = surface.holdOut()
    const b = surface.holdOut()
    expect(surface.isAttached()).toBe(false)
    a()
    a()
    expect(surface.isAttached()).toBe(false)
    b()
    expect(surface.isAttached()).toBe(true)
  })

  describe('page modes (engine plan A5)', () => {
    const area = { x: 100, y: 50, width: 600, height: 422 }
    let sent: Array<unknown>
    beforeEach(() => {
      sent = []
      surface = new WebviewSurface(host, contents, events, (page) => sent.push(page))
    })

    it('places a device as the native frame does: fitted, centred, its scale reported once, the element sent its rect in the clip', () => {
      surface.push({ bounds: area, clip: area }, 1, true)
      expect(sent).toEqual([])
      surface.setMode({ device: DEVICE_PROFILES.phone })
      const want = placePageView({ bounds: area, clip: area }, { device: DEVICE_PROFILES.phone }, host.getContentBounds(), 1)!
      expect(surface.placement()).toEqual(want)
      // 844 tall in 422: half size, centred across the 600 wide area.
      expect(want.view).toEqual({ x: 100 + Math.floor((600 - 195) / 2), y: 50, width: 195, height: 422 })
      expect(surface.placedScale).toBe(0.5)
      expect(surface.currentFit).toEqual({ kind: 'device', scale: 0.5 })
      expect(surface.placedDevice).toBe('phone')
      expect(events.onPlacement).toHaveBeenCalledExactlyOnceWith({ kind: 'device', scale: 0.5 })
      expect(sent).toEqual([{ x: Math.floor((600 - 195) / 2), y: 0, width: 195, height: 422 }])
      // The same push again changes nothing: no second fit, no second send.
      surface.push({ bounds: area, clip: area }, 2, true)
      expect(events.onPlacement).toHaveBeenCalledOnce()
      expect(sent).toHaveLength(1)
    })

    it('the width-only fit: a preset narrower than the area is centred at its width with no fit', () => {
      surface.setMode({ width: 375 })
      surface.push({ bounds: area, clip: area }, 1, true)
      expect(surface.currentFit).toBeNull()
      expect(surface.placedDevice).toBeNull()
      expect(sent).toEqual([{ x: Math.floor((600 - 375) / 2), y: 0, width: 375, height: 422 }])
    })

    it('back to full width fills the clip again (null) and clears the fit', () => {
      surface.setMode({ device: DEVICE_PROFILES.tablet })
      surface.push({ bounds: area, clip: area }, 1, true)
      surface.setMode('full')
      expect(sent.at(-1)).toBeNull()
      expect(events.onPlacement).toHaveBeenLastCalledWith(null)
      expect(surface.placedScale).toBe(1)
      expect(surface.placement()?.view).toEqual(area)
    })

    it('keeps the fit while hidden, and has no placed device while out', () => {
      surface.setMode({ device: DEVICE_PROFILES.phone })
      surface.push({ bounds: area, clip: area }, 1, true)
      surface.push({ bounds: area, clip: area }, 2, false)
      expect(surface.placedDevice).toBeNull()
      expect(surface.placedScale).toBe(0.5)
    })
  })

  it('pageInClip turns the placed view (DIP) into the element rect in the clip (CSS px) at Erfana\'s zoom', () => {
    const placed = placePageView({ bounds: rect(20), clip: rect(20) }, { width: 100 }, { width: 2000, height: 1600 }, 2)!
    expect(placed.view).toEqual({ x: 20 + Math.floor((600 - 100) / 2), y: 40, width: 100, height: 400 })
    expect(pageInClip(placed, rect(20), 2)).toEqual({ x: (20 + 250) / 2 - 10, y: 0, width: 50, height: 200 })
  })
})
