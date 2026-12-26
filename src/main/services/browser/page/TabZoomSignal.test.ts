// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { TabZoomSignal } from './TabZoomSignal'

describe('TabZoomSignal', () => {
  it('tells every listener of every change, until it unsubscribes', () => {
    const signal = new TabZoomSignal()
    const [stays, leaves] = [vi.fn(), vi.fn()]
    signal.watch(stays)
    const off = signal.watch(leaves)
    signal.changed()
    off()
    signal.changed()
    expect(stays).toHaveBeenCalledTimes(2)
    expect(leaves).toHaveBeenCalledTimes(1)
  })

  it('a listener that leaves while it is told keeps the others told', () => {
    const signal = new TabZoomSignal()
    const other = vi.fn()
    const off = signal.watch(() => off())
    signal.watch(other)
    signal.changed()
    expect(other).toHaveBeenCalledOnce()
  })
})
