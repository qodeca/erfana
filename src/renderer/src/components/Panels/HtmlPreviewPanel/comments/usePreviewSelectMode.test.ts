// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * When the HTML Preview's Select mode ends (#507 "When the mode ends", plan
 * D23; QG-9 F7): a reload the reader starts ends it, a live reload after a
 * save keeps it.
 */
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
const gateways = vi.hoisted(() => ({ selectMenu: vi.fn(async () => ({ ok: true })), onForwardedShortcut: vi.fn(() => () => undefined) }))
vi.mock('../../../../services/preview/commentGateway', () => ({ commentGateway: { selectMenu: gateways.selectMenu } }))
vi.mock('../../../../services/previewGateway', () => ({ previewGateway: { onForwardedShortcut: gateways.onForwardedShortcut } }))

import { usePreviewSelectMode, type UsePreviewSelectModeOptions } from './usePreviewSelectMode'

function options(overrides: Partial<UsePreviewSelectModeOptions> = {}): UsePreviewSelectModeOptions {
  return {
    panelId: 'preview-1',
    live: true,
    mode: true,
    busy: false,
    menuOpen: false,
    visible: true,
    filePath: '/proj/page.html',
    failed: false,
    turnOn: vi.fn(),
    turnOff: vi.fn(),
    ...overrides
  }
}

describe('usePreviewSelectMode – the mode\'s end (D23, QG-9 F7)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('endMode (the reader\'s Reload) turns the mode off, silently; with the mode off it does nothing', () => {
    const on = options()
    const { result, rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: on })
    result.current.endMode()
    expect(on.turnOff).toHaveBeenCalledTimes(1)
    const off = options({ mode: false })
    rerender(off)
    result.current.endMode()
    expect(off.turnOff).not.toHaveBeenCalled()
  })

  it('a live reload after a save keeps the mode: same page, still shown, no failure', () => {
    const first = options()
    const { rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: first })
    // The page reloads in place: the panel re-renders with the same facts.
    const again = options({ turnOff: first.turnOff })
    rerender(again)
    rerender({ ...again })
    expect(first.turnOff).not.toHaveBeenCalled()
  })

  it('another page, a hidden tab or a failed load ends it', () => {
    for (const change of [{ filePath: '/proj/other.html' }, { visible: false }, { failed: true }]) {
      const first = options()
      const { rerender } = renderHook((o: UsePreviewSelectModeOptions) => usePreviewSelectMode(o), { initialProps: first })
      rerender(options({ ...change, turnOff: first.turnOff }))
      expect(first.turnOff).toHaveBeenCalledTimes(1)
    }
  })
})
