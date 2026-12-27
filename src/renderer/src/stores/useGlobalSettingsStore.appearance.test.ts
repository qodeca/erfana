// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The preview width and terminal text size actions of the settings store. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { globalSettings } from '../test-utils/globalSettings'
import { useGlobalSettingsStore } from './useGlobalSettingsStore'

const api = { get: vi.fn(), set: vi.fn(), reset: vi.fn(), onSettingsChanged: vi.fn() }
const holder = window as unknown as { api?: Record<string, unknown> }
let before: Record<string, unknown> | undefined

beforeEach(() => {
  before = holder.api
  holder.api = { ...(holder.api ?? {}), globalSettings: api }
  api.set.mockResolvedValue({ success: true })
})
afterEach(() => {
  holder.api = before
  useGlobalSettingsStore.setState({ settings: null })
  vi.clearAllMocks()
})

describe('useGlobalSettingsStore – appearance', () => {
  it('saves the preview width and keeps the comments switch beside it', async () => {
    useGlobalSettingsStore.setState({ settings: globalSettings({ markdownPreview: { comments: { enabled: false } } }) })
    await useGlobalSettingsStore.getState().updateMarkdownPreviewFullWidth(true)
    expect(api.set).toHaveBeenCalledWith('markdownPreview', { comments: { enabled: false }, fullWidth: true })
    expect(useGlobalSettingsStore.getState().settings?.markdownPreview?.fullWidth).toBe(true)
  })

  it('saves the terminal text size', async () => {
    useGlobalSettingsStore.setState({ settings: globalSettings() })
    await useGlobalSettingsStore.getState().updateTerminalFontSize(18)
    expect(api.set).toHaveBeenCalledWith('terminalPanel', { fontSize: 18 })
    expect(useGlobalSettingsStore.getState().settings?.terminalPanel?.fontSize).toBe(18)
  })

  it('puts the old size back when the write is refused', async () => {
    useGlobalSettingsStore.setState({ settings: globalSettings({ terminalPanel: { fontSize: 14 } }) })
    api.set.mockResolvedValue({ success: false, error: 'nope' })
    await useGlobalSettingsStore.getState().updateTerminalFontSize(18)
    expect(useGlobalSettingsStore.getState().settings?.terminalPanel?.fontSize).toBe(14)
  })
})
