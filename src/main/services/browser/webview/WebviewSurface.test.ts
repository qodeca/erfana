// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { WebviewSurface } from './WebviewSurface'
import type { WebContents } from 'electron'

const rect = (y: number) => ({ x: 10, y, width: 300, height: 200 })

describe('WebviewSurface (engine plan A3)', () => {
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

  it('stays at the full width in device and width modes (A4), and keeps fit and scale neutral', () => {
    surface.setMode({ width: 375 })
    surface.push({ bounds: rect(20), clip: rect(20) }, 1, true)
    expect(surface.placement()?.view).toEqual(rect(20))
    expect(surface.placedScale).toBe(1)
    expect(surface.currentFit).toBeNull()
    expect(surface.placedDevice).toBeNull()
  })
})
