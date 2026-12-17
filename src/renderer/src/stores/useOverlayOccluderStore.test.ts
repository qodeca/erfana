// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for useOverlayOccluderStore (Issue #74, item 61).
 *
 * @see useOverlayOccluderStore.ts
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useOverlayOccluderStore } from './useOverlayOccluderStore'

/** Awaits one microtask turn so the store's coalesced flush runs. */
const flushMicrotasks = (): Promise<void> => Promise.resolve()

describe('useOverlayOccluderStore', () => {
  beforeEach(() => {
    useOverlayOccluderStore.getState().reset()
  })

  describe('counts and isOccluded', () => {
    it('is not occluded initially', () => {
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('becomes occluded after a register and reports live', () => {
      useOverlayOccluderStore.getState().register('dialog')
      // isOccluded reads LIVE counts — true synchronously, before any flush.
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
    })

    it('tracks counts per kind independently', async () => {
      const { register, unregister } = useOverlayOccluderStore.getState()
      register('dialog')
      register('toast')
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().counts).toEqual({ dialog: 1, toast: 1 })

      unregister('dialog')
      await flushMicrotasks()
      // dialog dropped to 0 → removed; toast remains → still occluded.
      expect(useOverlayOccluderStore.getState().counts).toEqual({ toast: 1 })
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
    })

    it('nests the same kind and only clears at zero', async () => {
      const { register, unregister } = useOverlayOccluderStore.getState()
      register('menu')
      register('menu')
      unregister('menu')
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
      unregister('menu')
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().counts).toEqual({})
    })

    it('clamps unregister below zero', async () => {
      useOverlayOccluderStore.getState().unregister('drag')
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().counts).toEqual({})
    })
  })

  describe('microtask coalescing', () => {
    it('notifies subscribers once per tick, not per mutation', async () => {
      const spy = vi.fn()
      const unsub = useOverlayOccluderStore.subscribe(spy)

      const { register } = useOverlayOccluderStore.getState()
      register('dialog')
      register('toast')
      register('menu')

      // No notification yet — the publish is deferred to a microtask.
      expect(spy).not.toHaveBeenCalled()

      await flushMicrotasks()
      expect(spy).toHaveBeenCalledTimes(1)
      unsub()
    })

    it('collapses a sync unregister→register into ONE notification with no 0-flap', async () => {
      // Arrange: an already-registered dialog, published.
      useOverlayOccluderStore.getState().register('dialog')
      await flushMicrotasks()

      const observed: boolean[] = []
      const unsub = useOverlayOccluderStore.subscribe(() => {
        // Record what a subscriber sees at notification time.
        observed.push(useOverlayOccluderStore.getState().isOccluded())
      })

      // Act: the BaseDialog zIndex-change shape — cleanup then body in one tick.
      const { register, unregister } = useOverlayOccluderStore.getState()
      unregister('dialog')
      register('dialog')

      await flushMicrotasks()

      // Assert: exactly one notification, and it never carried the transient 0.
      expect(observed).toEqual([true])
      unsub()
    })
  })

  describe('reset', () => {
    it('clears live and published counts', async () => {
      useOverlayOccluderStore.getState().register('overlay')
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)

      useOverlayOccluderStore.getState().reset()
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
      expect(useOverlayOccluderStore.getState().counts).toEqual({})
    })
  })

  describe('entries with rects (#530 slice 3)', () => {
    const MENU = { left: 10, top: 20, width: 200, height: 120 }

    it('keeps an entry with a rect apart from rectless ones', () => {
      const { register } = useOverlayOccluderStore.getState()
      register('menu', MENU)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(false)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([MENU])

      register('dialog')
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(true)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([MENU])
    })

    it('lists every rect in registration order, and none when empty', () => {
      const other = { left: 400, top: 0, width: 50, height: 50 }
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])
      const { register } = useOverlayOccluderStore.getState()
      register('menu', MENU)
      register('toast', other)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([MENU, other])
    })

    it('copies the rect, so mutating the caller’s object moves nothing', () => {
      const rect = { ...MENU }
      useOverlayOccluderStore.getState().register('menu', rect)
      rect.left = 999
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([MENU])
    })

    it('releases by id and publishes counts per kind', async () => {
      const { register, release } = useOverlayOccluderStore.getState()
      const menu = register('menu', MENU)
      const dialog = register('dialog')
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().counts).toEqual({ menu: 1, dialog: 1 })

      release(menu)
      release(menu) // already gone: a no-op
      await flushMicrotasks()
      expect(useOverlayOccluderStore.getState().counts).toEqual({ dialog: 1 })
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])

      release(dialog)
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('moves an entry with setRect and publishes once, and stays quiet for an unchanged rect', async () => {
      const id = useOverlayOccluderStore.getState().register('menu', MENU)
      await flushMicrotasks()
      const spy = vi.fn()
      const unsub = useOverlayOccluderStore.subscribe(spy)

      const moved = { ...MENU, top: 300 }
      useOverlayOccluderStore.getState().setRect(id, moved)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([moved])
      await flushMicrotasks()
      expect(spy).toHaveBeenCalledTimes(1)

      useOverlayOccluderStore.getState().setRect(id, { ...moved })
      await flushMicrotasks()
      expect(spy).toHaveBeenCalledTimes(1)
      unsub()
    })

    it('widens an entry to the whole window with setRect(null), and ignores an unknown id', () => {
      const id = useOverlayOccluderStore.getState().register('menu', MENU)
      useOverlayOccluderStore.getState().setRect(id, null)
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(true)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])

      useOverlayOccluderStore.getState().setRect(12345, MENU)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])
    })

    it('unregister(kind) removes a rectless entry before a rect one of the same kind', () => {
      const { register, unregister } = useOverlayOccluderStore.getState()
      register('menu')
      register('menu', MENU)
      unregister('menu')
      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(false)
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([MENU])

      unregister('menu')
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })

    it('reset clears entries with rects too', () => {
      useOverlayOccluderStore.getState().register('menu', MENU)
      useOverlayOccluderStore.getState().reset()
      expect(useOverlayOccluderStore.getState().occluderRects()).toEqual([])
      expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
    })
  })
})
