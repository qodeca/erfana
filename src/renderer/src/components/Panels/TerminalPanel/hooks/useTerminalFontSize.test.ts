// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Terminal } from '@xterm/xterm'
import { useTerminalFontSize } from './useTerminalFontSize'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { globalSettings } from '../../../../test-utils/globalSettings'

const fakeXterm = (): Terminal => ({ options: {} }) as unknown as Terminal
const setSize = (fontSize: number): void =>
  act(() => useGlobalSettingsStore.setState({ settings: globalSettings({ terminalPanel: { fontSize } }) }))

afterEach(() => useGlobalSettingsStore.setState({ settings: null }))

describe('useTerminalFontSize', () => {
  it('answers 12 px until settings load, then the saved size, and gives it to the open terminal', () => {
    const xtermRef = { current: fakeXterm() }
    const { result } = renderHook(() => useTerminalFontSize(xtermRef, 't1'))
    expect(result.current).toBe(12)
    setSize(18)
    expect(result.current).toBe(18)
    expect(xtermRef.current.options.fontSize).toBe(18)
  })

  it('gives the size to the terminal of the next session', () => {
    setSize(18)
    const xtermRef: { current: Terminal | null } = { current: null }
    const { rerender } = renderHook(({ id }) => useTerminalFontSize(xtermRef, id), {
      initialProps: { id: null as string | null }
    })
    xtermRef.current = fakeXterm()
    rerender({ id: 't2' })
    expect(xtermRef.current.options.fontSize).toBe(18)
  })
})
