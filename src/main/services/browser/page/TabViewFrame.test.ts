// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A tab's page view in its window (025-FR-007, 025-FR-012, ADR 0011
 * decision 6, #497): stale pushes dropped, hidden tabs detached, the page
 * area parent placed on the page area, presets re-placed at once, and the
 * shrink-to-fit emulation applied only on a change.
 */
import { describe, expect, it, vi } from 'vitest'
import { DEVICE_PROFILES } from '../../../../shared/browser/deviceProfiles'
import { TabViewFrame, type ClipView, type FrameHost, type TabViewFrameDeps } from './TabViewFrame'
import type { PageMode } from './widthPresetLayout'

const PHONE: PageMode = { device: DEVICE_PROFILES.phone }
const TABLET: PageMode = { device: DEVICE_PROFILES.tablet }

const AREA = { x: 320, y: 80, width: 860, height: 620 }

function setup(withClip: boolean) {
  let destroyed = false
  const contentView = { addChildView: vi.fn(), removeChildView: vi.fn() }
  const host: FrameHost = {
    isDestroyed: () => destroyed,
    getContentBounds: () => ({ width: 1200, height: 800 }),
    contentView,
    webContents: { getZoomFactor: () => 1 }
  }
  const view = { setBounds: vi.fn() }
  const clip = withClip ? { setBounds: vi.fn(), addChildView: vi.fn<ClipView['addChildView']>() } : null
  const onShown = vi.fn()
  const onPageMoved = vi.fn()
  const emulate = vi.fn<TabViewFrameDeps['onPlacement']>()
  const frame = new TabViewFrame({ host, view, clip, onShown, onPageMoved, onPlacement: emulate })
  return { frame, host, view, clip, contentView, onShown, onPageMoved, emulate, destroy: () => (destroyed = true) }
}

describe('TabViewFrame', () => {
  it('puts the page view in its clipping parent once, and the parent in the window when shown', () => {
    const { frame, view, clip, contentView, onShown } = setup(true)
    expect(clip!.addChildView).toHaveBeenCalledWith(view)
    expect(frame.push({ bounds: AREA, clip: AREA }, 1, true)).toBe(true)
    expect(contentView.addChildView).toHaveBeenCalledWith(clip)
    expect(clip!.setBounds).toHaveBeenCalledWith(AREA)
    expect(view.setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 860, height: 620 })
    expect(onShown).toHaveBeenCalledWith(true)
    expect(frame.isAttached()).toBe(true)
    expect(frame.placement()?.view).toEqual(AREA)
  })

  it('without a clipping parent puts the page view straight into the window', () => {
    const { frame, view, contentView } = setup(false)
    frame.push({ bounds: AREA, clip: AREA }, 1, true)
    expect(contentView.addChildView).toHaveBeenCalledWith(view)
    expect(view.setBounds).toHaveBeenCalledWith(AREA)
  })

  it('drops a push older than the last applied one, and answers null once the window is gone', () => {
    const { frame, view, destroy } = setup(false)
    frame.push({ bounds: AREA, clip: AREA }, 5, true)
    expect(frame.push({ bounds: AREA, clip: AREA }, 5, true)).toBeNull()
    expect(frame.push({ bounds: AREA, clip: AREA }, 4, true)).toBeNull()
    expect(view.setBounds).toHaveBeenCalledTimes(1)
    destroy()
    expect(frame.push({ bounds: AREA, clip: AREA }, 6, true)).toBeNull()
  })

  it('025-AC-007 detaches a hidden tab without destroying it, and reports the move only while shown', () => {
    const { frame, clip, contentView, onShown, onPageMoved } = setup(true)
    frame.push({ bounds: AREA, clip: AREA }, 1, true)
    frame.push({ bounds: { ...AREA, y: 120 }, clip: { ...AREA, y: 120 } }, 2, true)
    expect(onPageMoved).toHaveBeenCalledTimes(1)
    expect(frame.push({ bounds: AREA, clip: AREA }, 3, false)).toBe(false)
    expect(contentView.removeChildView).toHaveBeenCalledWith(clip)
    expect(onShown).toHaveBeenLastCalledWith(false)
    expect(frame.placement()).toBeNull()
    frame.push({ bounds: AREA, clip: AREA }, 4, true)
    expect(onPageMoved).toHaveBeenCalledTimes(1)
    frame.detach()
    frame.detach()
    expect(contentView.removeChildView).toHaveBeenCalledTimes(2)
  })

  it('025-AC-012 re-places the view at once when the mode changes, and ignores the same mode', () => {
    const { frame, view, emulate } = setup(true)
    frame.setMode({ width: 390 })
    expect(view.setBounds).not.toHaveBeenCalled()
    frame.push({ bounds: AREA, clip: AREA }, 1, true)
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 235, y: 0, width: 390, height: 620 })
    frame.setMode({ width: 768 })
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 46, y: 0, width: 768, height: 620 })
    const calls = view.setBounds.mock.calls.length
    frame.setMode({ width: 768 })
    expect(view.setBounds).toHaveBeenCalledTimes(calls)
    // #499: a device is fitted by height in a 620 DIP area, centred, and its scale reported once.
    frame.setMode(PHONE)
    const w = Math.floor(390 * (620 / 844))
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: Math.floor((860 - w) / 2), y: 0, width: w, height: 620 })
    expect(emulate).toHaveBeenLastCalledWith({ kind: 'device', scale: expect.closeTo(620 / 844, 2) })
    expect(frame.placedScale).toBeLessThan(1)
    frame.push({ bounds: AREA, clip: AREA }, 2, true)
    frame.setMode({ device: DEVICE_PROFILES.phone })
    expect(emulate).toHaveBeenCalledTimes(1)
    frame.setMode(TABLET)
    expect(emulate).toHaveBeenCalledTimes(2)
    expect(frame.currentFit).toEqual({ kind: 'device', scale: expect.closeTo(620 / 1024, 2) })
  })

  it('#499 L-1 names the device the view is placed at, and none while the view is out (the fit kept is the old one)', () => {
    const { frame } = setup(true)
    frame.setMode(PHONE)
    expect(frame.placedDevice).toBeNull()
    frame.push({ bounds: AREA, clip: AREA }, 1, true)
    expect(frame.placedDevice).toBe('phone')
    // Held out for a capture: a turn re-places nothing, so the fit is still Phone's.
    const release = frame.holdOut()
    const portraitFit = frame.currentFit
    frame.setMode({ device: DEVICE_PROFILES.phoneLandscape })
    expect(frame.placedDevice).toBeNull()
    expect(frame.currentFit).toEqual(portraitFit)
    release()
    expect(frame.placedDevice).toBe('phoneLandscape')
    // Hidden by the renderer, and below the fit floor.
    frame.push({ bounds: AREA, clip: AREA }, 2, false)
    expect(frame.placedDevice).toBeNull()
    const tiny = { ...AREA, height: 10 }
    frame.push({ bounds: tiny, clip: tiny }, 3, true)
    expect(frame.placedDevice).toBeNull()
    frame.push({ bounds: AREA, clip: AREA }, 4, true)
    frame.setMode({ width: 390 })
    expect(frame.placedDevice).toBeNull()
  })

  it('reports every placement change – placed, moved, taken out – to its watchers until they unsubscribe', () => {
    const { frame } = setup(true)
    const seen: Array<unknown> = []
    const off = frame.watchPlacement(() => seen.push(frame.placement()?.view ?? null))
    frame.push({ bounds: AREA, clip: AREA }, 1, true)
    frame.push({ bounds: { ...AREA, y: 120, height: 580 }, clip: { ...AREA, y: 120, height: 580 } }, 2, true)
    frame.detach()
    frame.detach()
    expect(seen).toEqual([AREA, { ...AREA, y: 120, height: 580 }, null])
    // Hidden by the renderer: taken out, reported once.
    frame.push({ bounds: AREA, clip: AREA }, 3, true)
    frame.push({ bounds: AREA, clip: AREA }, 4, false)
    expect(seen.slice(3)).toEqual([AREA, null])
    off()
    frame.push({ bounds: AREA, clip: AREA }, 5, true)
    expect(seen).toHaveLength(5)
  })

  describe('#497 width-only shrink to fit (the fallback)', () => {
    const NARROW = { x: 320, y: 80, width: 300, height: 620 }
    const fitFor = (width: number, area = NARROW) => ({ kind: 'width', width, height: Math.round(area.height / (area.width / width)), scale: area.width / width })

    it('keeps the view inside a narrow area and emulates the preset once, however many pushes come', () => {
      const { frame, view, emulate } = setup(true)
      frame.setMode({ width: 768 })
      frame.push({ bounds: NARROW, clip: NARROW }, 1, true)
      expect(view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 300, height: 620 })
      expect(emulate).toHaveBeenCalledTimes(1)
      expect(emulate).toHaveBeenLastCalledWith(fitFor(768))
      expect(frame.placedScale).toBeCloseTo(300 / 768, 10)
      for (let seq = 2; seq < 10; seq++) frame.push({ bounds: NARROW, clip: NARROW }, seq, true)
      expect(emulate).toHaveBeenCalledTimes(1)
    })

    it('applies again when the scale or the height changes', () => {
      const { frame, emulate } = setup(false)
      frame.setMode({ width: 768 })
      frame.push({ bounds: NARROW, clip: NARROW }, 1, true)
      const narrower = { ...NARROW, width: 280 }
      frame.push({ bounds: narrower, clip: narrower }, 2, true)
      expect(emulate).toHaveBeenLastCalledWith(fitFor(768, narrower))
      const shorter = { ...narrower, height: 500 }
      frame.push({ bounds: shorter, clip: shorter }, 3, true)
      expect(emulate).toHaveBeenLastCalledWith(fitFor(768, shorter))
      expect(emulate).toHaveBeenCalledTimes(3)
    })

    it('clears it once at Full width and once when the area becomes wide enough', () => {
      const { frame, emulate } = setup(true)
      frame.setMode({ width: 390 })
      frame.push({ bounds: NARROW, clip: NARROW }, 1, true)
      frame.push({ bounds: AREA, clip: AREA }, 2, true)
      frame.push({ bounds: AREA, clip: AREA }, 3, true)
      expect(emulate.mock.calls).toEqual([[fitFor(390)], [null]])
      expect(frame.placedScale).toBe(1)
      frame.push({ bounds: NARROW, clip: NARROW }, 4, true)
      frame.setMode('full')
      frame.setMode('full')
      expect(emulate.mock.calls.slice(2)).toEqual([[fitFor(390)], [null]])
    })

    it('never emulates at Full width or in a wide area', () => {
      const { frame, emulate } = setup(true)
      // Full width in a narrow area: the view is the area, nothing to emulate.
      frame.push({ bounds: NARROW, clip: NARROW }, 1, true)
      frame.push({ bounds: AREA, clip: AREA }, 2, true)
      frame.setMode({ width: 768 })
      frame.setMode({ width: 390 })
      expect(emulate).not.toHaveBeenCalled()
      expect(frame.placedScale).toBe(1)
    })

    it('keeps the emulation while hidden or detached, so a menu over the still image does not re-lay the page', () => {
      const { frame, emulate } = setup(true)
      frame.setMode({ width: 768 })
      frame.push({ bounds: NARROW, clip: NARROW }, 1, true)
      frame.push({ bounds: NARROW, clip: NARROW }, 2, false)
      frame.detach()
      expect(emulate).toHaveBeenCalledTimes(1)
      expect(frame.placedScale).toBeCloseTo(300 / 768, 10)
      frame.push({ bounds: NARROW, clip: NARROW }, 3, true)
      expect(emulate).toHaveBeenCalledTimes(1)
    })
  })

  it('#499 holds the view out of the window for the device-size capture: pushes are kept and applied at the last release', () => {
    const { frame, clip, contentView, onShown } = setup(true)
    frame.push({ bounds: AREA, clip: AREA }, 1, false)
    const first = frame.holdOut()
    const second = frame.holdOut()
    // The menu closes meanwhile: the renderer shows the page again, but the capture still runs.
    expect(frame.push({ bounds: AREA, clip: AREA }, 2, true)).toBe(false)
    expect(contentView.addChildView).not.toHaveBeenCalled()
    first()
    first()
    expect(frame.isAttached()).toBe(false)
    second()
    expect(contentView.addChildView).toHaveBeenCalledWith(clip)
    expect(onShown).toHaveBeenLastCalledWith(true)
  })

  it('#499 a hold takes a shown view out at once, and a release with nothing pushed leaves it out', () => {
    const shown = setup(false)
    shown.frame.push({ bounds: AREA, clip: AREA }, 1, true)
    const release = shown.frame.holdOut()
    expect(shown.frame.isAttached()).toBe(false)
    release()
    expect(shown.frame.isAttached()).toBe(true)
    const empty = setup(false)
    empty.frame.holdOut()()
    expect(empty.frame.isAttached()).toBe(false)
  })
})
