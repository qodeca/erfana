// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isMenuClick } from './menuClick'
import { isMacOS } from './platform'

vi.mock('./platform', () => ({ isMacOS: vi.fn() }))

describe('isMenuClick', () => {
  beforeEach(() => vi.mocked(isMacOS).mockReturnValue(false))

  it('is the right button on every platform', () => {
    expect(isMenuClick({ button: 2, ctrlKey: false })).toBe(true)
    expect(isMenuClick({ button: 0, ctrlKey: false })).toBe(false)
    expect(isMenuClick({ button: 1, ctrlKey: false })).toBe(false)
  })

  it('is Ctrl-click on macOS only: elsewhere that opens the system browser', () => {
    expect(isMenuClick({ button: 0, ctrlKey: true })).toBe(false)
    vi.mocked(isMacOS).mockReturnValue(true)
    expect(isMenuClick({ button: 0, ctrlKey: true })).toBe(true)
  })
})
