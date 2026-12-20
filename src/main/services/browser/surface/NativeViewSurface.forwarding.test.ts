// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * NativeViewSurface passes every call straight to its TabViewFrame, with the
 * same arguments and the frame's own result (engine plan A2: no behaviour change).
 * Own file: the frame mock hoists to module scope.
 */
import { describe, it, expect, vi } from 'vitest'

const frame = vi.hoisted(() => ({
  deps: null as unknown,
  push: vi.fn(() => 'pushed'),
  isAttached: vi.fn(() => 'attached'),
  placement: vi.fn(() => 'placement'),
  watchPlacement: vi.fn(() => 'unwatch'),
  holdOut: vi.fn(() => 'release'),
  setMode: vi.fn(),
  detach: vi.fn(),
  placedScale: 0.5,
  currentFit: 'fit',
  placedDevice: 'phone'
}))

vi.mock('../page/TabViewFrame', () => ({
  TabViewFrame: vi.fn(function (this: unknown, deps: unknown) {
    frame.deps = deps
    return frame
  })
}))

import { nativeViewSurface } from './NativeViewSurface'

describe('NativeViewSurface forwarding', () => {
  it('builds the frame from the host, view, clip and events, and forwards each call with its arguments', () => {
    const host = { id: 1 } as never
    const view = { webContents: { id: 9 }, setBounds: vi.fn() } as never
    const clip = { setBounds: vi.fn(), addChildView: vi.fn() }
    const events = { onShown: vi.fn(), onPageMoved: vi.fn(), onPlacement: vi.fn() }
    const s = nativeViewSurface(host, view, () => clip)(events)
    expect(frame.deps).toEqual({ host, view, clip, ...events })

    const push = { bounds: { x: 1, y: 2, width: 3, height: 4 }, clip: { x: 1, y: 2, width: 3, height: 4 } }
    expect(s.push(push, 7, false)).toBe('pushed')
    expect(frame.push).toHaveBeenCalledWith(push, 7, false)
    expect(s.isAttached()).toBe('attached')
    expect(s.placement()).toBe('placement')
    const listener = (): void => undefined
    expect(s.watchPlacement(listener)).toBe('unwatch')
    expect(frame.watchPlacement).toHaveBeenCalledWith(listener)
    expect(s.holdOut()).toBe('release')
    s.setMode({ width: 375 })
    expect(frame.setMode).toHaveBeenCalledWith({ width: 375 })
    s.detach()
    expect(frame.detach).toHaveBeenCalledTimes(1)
    expect([s.placedScale, s.currentFit, s.placedDevice]).toEqual([0.5, 'fit', 'phone'])
  })

  it('builds the frame without a clip when no page-area parent is made', () => {
    nativeViewSurface({ id: 2 } as never, { webContents: {} } as never)({ onShown: vi.fn(), onPageMoved: vi.fn(), onPlacement: vi.fn() })
    expect(frame.deps).toMatchObject({ clip: null })
  })
})
