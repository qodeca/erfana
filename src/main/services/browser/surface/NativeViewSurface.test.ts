// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, vi } from 'vitest'
import { fakeHost, fakeView } from '../__test-helpers__/fakeBrowserView'
import { NativeViewSurface, nativeViewSurface } from './NativeViewSurface'
import { deviceProfile } from '../../../../shared/browser/deviceProfiles'

const events = () => ({ onShown: vi.fn(), onPageMoved: vi.fn(), onPlacement: vi.fn() })
const RECT = { x: 0, y: 40, width: 800, height: 600 }

describe('NativeViewSurface', () => {
  it('is the view engine around the page view’s webContents', () => {
    const view = fakeView()
    const surface = nativeViewSurface(fakeHost().host, view.view)(events())
    expect(surface).toBeInstanceOf(NativeViewSurface)
    expect(surface.engine).toBe('view')
    expect(surface.contents).toBe(view.contents)
  })

  it('places, reports and takes the page out through its frame', () => {
    const host = fakeHost()
    const view = fakeView()
    const ev = events()
    const surface = nativeViewSurface(host.host, view.view)(ev)
    const moved = vi.fn()
    const stop = surface.watchPlacement(moved)
    expect(surface.isAttached()).toBe(false)
    expect(surface.placement()).toBeNull()
    expect(surface.push({ bounds: RECT, clip: RECT }, 1, true)).toBe(true)
    expect(surface.isAttached()).toBe(true)
    expect(ev.onShown).toHaveBeenCalledWith(true)
    expect(host.addChildView).toHaveBeenCalledTimes(1)
    expect(surface.placement()).not.toBeNull()
    expect(moved).toHaveBeenCalled()
    expect(surface.push({ bounds: RECT, clip: RECT }, 0, true)).toBeNull()
    expect(surface.placedScale).toBe(1)
    expect(surface.currentFit).toBeNull()
    expect(surface.placedDevice).toBeNull()
    surface.setMode('full')
    expect(surface.isAttached()).toBe(true)
    const release = surface.holdOut()
    expect(surface.isAttached()).toBe(false)
    expect(ev.onShown).toHaveBeenLastCalledWith(false)
    release()
    expect(surface.isAttached()).toBe(true)
    expect(ev.onShown).toHaveBeenLastCalledWith(true)
    expect(host.addChildView).toHaveBeenCalledTimes(2)
    stop()
    const calls = moved.mock.calls.length
    surface.detach()
    expect(surface.isAttached()).toBe(false)
    expect(surface.placement()).toBeNull()
    expect(host.removeChildView).toHaveBeenLastCalledWith(view.view)
    expect(ev.onShown).toHaveBeenLastCalledWith(false)
    expect(moved).toHaveBeenCalledTimes(calls)
  })

  it('places a device-mode page at the device and reports the new fit', () => {
    const ev = events()
    const surface = nativeViewSurface(fakeHost().host, fakeView().view)(ev)
    surface.push({ bounds: RECT, clip: RECT }, 1, true)
    expect(ev.onPlacement).not.toHaveBeenCalled()
    surface.setMode({ device: deviceProfile('phone') })
    expect(surface.placedDevice).toBe('phone')
    expect(surface.currentFit).toMatchObject({ kind: 'device' })
    expect(ev.onPlacement).toHaveBeenLastCalledWith(surface.currentFit)
    expect(surface.placedScale).toBe(surface.currentFit?.scale)
    surface.setMode('full')
    expect(surface.placedDevice).toBeNull()
    expect(ev.onPlacement).toHaveBeenLastCalledWith(null)
  })

  it('puts the page view into a fresh page-area parent when one is made', () => {
    const clip = { setBounds: vi.fn(), addChildView: vi.fn() }
    const view = fakeView()
    nativeViewSurface(fakeHost().host, view.view, () => clip)(events())
    expect(clip.addChildView).toHaveBeenCalledWith(view.view)
  })
})
