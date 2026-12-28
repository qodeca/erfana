// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'
import { usePreviewCloseKey } from './usePreviewCloseKey'

vi.mock('../../../../utils/platform', () => ({ isMacOS: () => true }))

const press = (init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: 'w', metaKey: true, bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  return event
}

afterEach(cleanup)

describe('usePreviewCloseKey', () => {
  it('closes one tab per press, also when the next tab becomes active at once', () => {
    const next = { isActive: false, close: vi.fn() }
    const active = { isActive: true, close: vi.fn(() => { next.isActive = true }) }
    renderHook(() => usePreviewCloseKey(active))
    renderHook(() => usePreviewCloseKey(next))
    expect(press().defaultPrevented).toBe(true)
    expect(active.close).toHaveBeenCalledTimes(1)
    expect(next.close).not.toHaveBeenCalled()
  })

  it('leaves an inactive tab and other keys alone', () => {
    const inactive = { isActive: false, close: vi.fn() }
    const active = { isActive: true, close: vi.fn() }
    renderHook(() => usePreviewCloseKey(inactive))
    renderHook(() => usePreviewCloseKey(active))
    press({ shiftKey: true })
    press({ altKey: true })
    press({ metaKey: false })
    expect(inactive.close).not.toHaveBeenCalled()
    expect(active.close).not.toHaveBeenCalled()
  })
})
