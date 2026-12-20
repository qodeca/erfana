// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ mac: true }))
vi.mock('../../../utils/platform', () => ({
  isMacOS: () => platform.mac,
  isWindows: () => !platform.mac
}))

import { browserShortcut } from './browserShortcuts'

afterEach(() => {
  platform.mac = true
})

describe('browserShortcut', () => {
  it('names the macOS keys', () => {
    expect(browserShortcut('back')).toEqual({ label: '⌘[' })
    expect(browserShortcut('forward')).toEqual({ label: '⌘]' })
    expect(browserShortcut('reload')).toEqual({ label: '⌘R' })
    expect(browserShortcut('close')).toEqual({ label: '⌘W' })
    expect(browserShortcut('pick')).toEqual({ label: '⌘E' })
    expect(browserShortcut('devTools')).toEqual({ label: 'F12' })
    expect(browserShortcut('zoomReset')).toEqual({ label: '⌘0' })
    expect(browserShortcut('find')).toEqual({ label: '⌘F' })
  })

  it('names the Windows and Linux keys', () => {
    platform.mac = false
    expect(browserShortcut('back')).toEqual({ label: 'Alt+←' })
    expect(browserShortcut('forward')).toEqual({ label: 'Alt+→' })
    expect(browserShortcut('reload')).toEqual({ label: 'Ctrl+R or F5' })
    expect(browserShortcut('pick')).toEqual({ label: 'Ctrl+E' })
    expect(browserShortcut('zoomReset')).toEqual({ label: 'Ctrl+0' })
    expect(browserShortcut('find')).toEqual({ label: 'Ctrl+F' })
  })
})
