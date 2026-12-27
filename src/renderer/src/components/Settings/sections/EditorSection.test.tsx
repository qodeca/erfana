// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Settings > Editor > Full width Markdown preview; Preserve line breaks is held by SettingsOverlay.test.tsx. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { globalSettings } from '../../../test-utils/globalSettings'
import { EditorSection } from './EditorSection'
import { FULL_WIDTH_SETTING_COPY } from './editorSectionCopy'

const LABEL = 'Full width Markdown preview'

afterEach(() => useGlobalSettingsStore.setState({ settings: null }))

describe('EditorSection – full width', () => {
  it('is off by default, shows a saved on, and is disabled until settings load', () => {
    const { rerender } = render(<EditorSection />)
    expect(screen.getByRole('checkbox', { name: LABEL })).toBeDisabled()
    useGlobalSettingsStore.setState({ settings: globalSettings() })
    rerender(<EditorSection />)
    expect(screen.getByRole('checkbox', { name: LABEL })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: LABEL })).not.toBeChecked()
    useGlobalSettingsStore.setState({ settings: globalSettings({ markdownPreview: { fullWidth: true } }) })
    rerender(<EditorSection />)
    expect(screen.getByRole('checkbox', { name: LABEL })).toBeChecked()
  })

  it('writes the toggle through the store', () => {
    const update = vi.fn(async () => {})
    useGlobalSettingsStore.setState({ settings: globalSettings(), updateMarkdownPreviewFullWidth: update })
    render(<EditorSection />)
    fireEvent.click(screen.getByRole('checkbox', { name: LABEL }))
    expect(update).toHaveBeenCalledWith(true)
  })

  it('tells a screen reader what the switch does', () => {
    render(<EditorSection />)
    expect(screen.getByRole('checkbox', { name: LABEL })).toHaveAccessibleDescription(FULL_WIDTH_SETTING_COPY.description)
  })
})
