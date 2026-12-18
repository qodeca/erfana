// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for the ContextMenu → overlay-occluder wiring (Issue #74, item 66).
 *
 * Every shared context menu (editor/terminal/preview/tree) occludes for its
 * whole placed lifetime, via `useOccluder('menu', …)` – with its measured rect
 * (#530 slice 3), so only the native views it overlaps hide.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render } from '@testing-library/react'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { useOverlayOccluderStore } from '../../stores/useOverlayOccluderStore'

describe('ContextMenu occluder (item 66)', () => {
  let portalRoot: HTMLDivElement

  beforeEach(() => {
    useOverlayOccluderStore.getState().reset()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    document.body.removeChild(portalRoot)
  })

  const items: ContextMenuItem[] = [{ label: 'Copy', action: vi.fn() }]

  it('raises a menu occluder while mounted and releases it on unmount', () => {
    const { unmount } = render(<ContextMenu x={10} y={20} items={items} onClose={vi.fn()} />)

    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(true)

    unmount()
    expect(useOverlayOccluderStore.getState().isOccluded()).toBe(false)
  })

  describe('its measured rect (#530 slice 3)', () => {
    /** Where the placed menu reports itself; jsdom lays nothing out. */
    let menuBox = { left: 0, top: 0, width: 0, height: 0 }

    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute('role') !== 'menu') return new DOMRect(0, 0, 0, 0)
        return new DOMRect(menuBox.left, menuBox.top, menuBox.width, menuBox.height)
      })
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('registers the rect it was placed at, not a whole-window occluder', () => {
      menuBox = { left: 18, top: 28, width: 180, height: 96 }
      render(<ContextMenu x={10} y={20} items={items} onClose={vi.fn()} />)

      const store = useOverlayOccluderStore.getState()
      expect(store.hasRectlessOccluder()).toBe(false)
      expect(store.occluderRects()).toEqual([{ left: 18, top: 28, width: 180, height: 96 }])
    })

    it('re-registers the rect when it is placed again, keeping one entry', async () => {
      menuBox = { left: 18, top: 28, width: 180, height: 96 }
      const { rerender } = render(<ContextMenu x={10} y={20} items={items} onClose={vi.fn()} />)

      menuBox = { left: 308, top: 408, width: 180, height: 96 }
      rerender(<ContextMenu x={300} y={400} items={items} onClose={vi.fn()} />)
      await Promise.resolve()

      const store = useOverlayOccluderStore.getState()
      expect(store.occluderRects()).toEqual([{ left: 308, top: 408, width: 180, height: 96 }])
      expect(store.counts).toEqual({ menu: 1 })
    })

    it('covers the whole window while its measure has no area (fail-closed)', () => {
      menuBox = { left: 18, top: 28, width: 0, height: 0 }
      render(<ContextMenu x={10} y={20} items={items} onClose={vi.fn()} />)

      expect(useOverlayOccluderStore.getState().hasRectlessOccluder()).toBe(true)
    })
  })
})
