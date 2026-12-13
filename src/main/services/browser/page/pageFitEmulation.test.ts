// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The width-only fit (#497, the #499 fallback): the emulation keeps the
 * desktop screen and the screen's own pixel ratio, and never touches a
 * destroyed page.
 */
import { describe, expect, it, vi } from 'vitest'
import { disableWidthFit, enableWidthFit } from './pageFitEmulation'

function fakeContents() {
  let destroyed = false
  const contents = { isDestroyed: () => destroyed, enableDeviceEmulation: vi.fn(), disableDeviceEmulation: vi.fn() }
  return { contents, destroy: () => (destroyed = true) }
}

const FIT = { width: 768, height: 1587, scale: 300 / 768 }

describe('pageFitEmulation', () => {
  it('emulates the preset size on a desktop screen at the screen pixel ratio, drawn at the scale', () => {
    const { contents } = fakeContents()
    enableWidthFit(contents, FIT)
    expect(contents.enableDeviceEmulation).toHaveBeenCalledWith({
      screenPosition: 'desktop',
      screenSize: { width: 768, height: 1587 },
      viewSize: { width: 768, height: 1587 },
      viewPosition: { x: 0, y: 0 },
      deviceScaleFactor: 0,
      scale: 300 / 768
    })
    disableWidthFit(contents)
    expect(contents.disableDeviceEmulation).toHaveBeenCalledTimes(1)
  })

  it('does nothing to a destroyed page', () => {
    const { contents, destroy } = fakeContents()
    destroy()
    enableWidthFit(contents, FIT)
    disableWidthFit(contents)
    expect(contents.enableDeviceEmulation).not.toHaveBeenCalled()
    expect(contents.disableDeviceEmulation).not.toHaveBeenCalled()
  })
})
