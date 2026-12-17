// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for useOccluder (Issue #74, item 62).
 *
 * @see useOccluder.ts
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useOccluder } from './useOccluder'
import { useOverlayOccluderStore } from '../stores/useOverlayOccluderStore'

/** Awaits one microtask turn so the store's coalesced flush runs. */
const flushMicrotasks = (): Promise<void> => Promise.resolve()

describe('useOccluder', () => {
  beforeEach(() => {
    useOverlayOccluderStore.getState().reset()
  })

  it('registers when active is true', () => {
    renderHook(() => useOccluder('menu', true))
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
  })

  it('does not register when active is false', () => {
    renderHook(() => useOccluder('menu', false))
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  it('releases on unmount', () => {
    const { unmount } = renderHook(() => useOccluder('overlay', true))
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)

    unmount()
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  it('registers/releases as active toggles', () => {
    const { rerender } = renderHook(({ active }) => useOccluder('toast', active), {
      initialProps: { active: false }
    })
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)

    rerender({ active: true })
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)

    rerender({ active: false })
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  it('does not stack counts across a stable active=true render', async () => {
    const { rerender, unmount } = renderHook(() => useOccluder('dialog', true))
    rerender()
    await flushMicrotasks()
    // A re-render with unchanged deps must not double-register.
    expect(useOverlayOccluderStore.getState().counts).toEqual({ dialog: 1 })

    unmount()
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  describe('with a rect (#530 slice 3)', () => {
    const RECT = { left: 10, top: 20, width: 200, height: 120 }

    it('registers the rect, not a whole-window occluder', () => {
      renderHook(() => useOccluder('menu', true, RECT))
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(false)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([RECT])
    })

    it('moves the entry in place when the rect changes, without releasing it', async () => {
      const { rerender } = renderHook(({ rect }) => useOccluder('menu', true, rect), {
        initialProps: { rect: RECT }
      })
      await flushMicrotasks()
      const observed: boolean[] = []
      const unsub = useOverlayOccluderStore.subscribe(() => {
        observed.push(useOverlayOccluderStore.getState().isOccluded())
      })

      const moved = { ...RECT, left: 500 }
      rerender({ rect: moved })
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([moved])
      expect(useOverlayOccluderStore.getState().counts).toEqual({ menu: 1 })
      // One notification, never a released (false) state in between.
      expect(observed).toEqual([true])
      unsub()
    })

    it('becomes whole-window when the rect goes away, and carries the rect after an active toggle', () => {
      const { rerender } = renderHook(
        ({ active, rect }: { active: boolean; rect?: typeof RECT }) => useOccluder('menu', active, rect),
        { initialProps: { active: true, rect: RECT as typeof RECT | undefined } }
      )
      rerender({ active: true, rect: undefined })
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(true)

      rerender({ active: false, rect: RECT })
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      rerender({ active: true, rect: RECT })
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(false)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([RECT])
    })

    it('releases the rect entry on unmount', () => {
      const { unmount } = renderHook(() => useOccluder('menu', true, RECT))
      unmount()
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])
    })
  })
})

