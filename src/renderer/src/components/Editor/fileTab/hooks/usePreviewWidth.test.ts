// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The width of one preview tab: the default from Settings until the tab's own button is used. */
import { afterEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePreviewWidth } from './usePreviewWidth'
import { useGlobalSettingsStore } from '../../../../stores/useGlobalSettingsStore'
import { globalSettings } from '../../../../test-utils/globalSettings'

function setDefault(fullWidth: boolean): void {
  act(() => useGlobalSettingsStore.setState({ settings: globalSettings({ markdownPreview: { fullWidth } }) }))
}

afterEach(() => useGlobalSettingsStore.setState({ settings: null }))

describe('usePreviewWidth', () => {
  it('has the reading width until settings load, and when they do not name it', () => {
    const { result } = renderHook(() => usePreviewWidth())
    expect(result.current.fullWidth).toBe(false)
    act(() => useGlobalSettingsStore.setState({ settings: globalSettings() }))
    expect(result.current.fullWidth).toBe(false)
  })

  it('follows the default live', () => {
    const { result } = renderHook(() => usePreviewWidth())
    setDefault(true)
    expect(result.current.fullWidth).toBe(true)
    setDefault(false)
    expect(result.current.fullWidth).toBe(false)
  })

  it('the button changes only its own tab, and not the default', () => {
    setDefault(false)
    const own = renderHook(() => usePreviewWidth())
    const other = renderHook(() => usePreviewWidth())
    act(() => own.result.current.toggleFullWidth())
    expect(own.result.current.fullWidth).toBe(true)
    expect(other.result.current.fullWidth).toBe(false)
    expect(useGlobalSettingsStore.getState().settings?.markdownPreview?.fullWidth).toBe(false)
  })

  it('keeps a width of its own when the default changes, and follows again once switched back to the default', () => {
    setDefault(false)
    const { result } = renderHook(() => usePreviewWidth())
    act(() => result.current.toggleFullWidth())
    setDefault(true)
    setDefault(false)
    expect(result.current.fullWidth).toBe(true)
    act(() => result.current.toggleFullWidth())
    expect(result.current.fullWidth).toBe(false)
    setDefault(true)
    expect(result.current.fullWidth).toBe(true)
  })
})
