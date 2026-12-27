// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Settings > Terminal > Font size (`terminalPanel.fontSize`). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { globalSettings } from '../../../test-utils/globalSettings'
import { TerminalSection } from './TerminalSection'

const select = (): HTMLSelectElement => screen.getByRole('combobox', { name: 'Font size' })

afterEach(() => useGlobalSettingsStore.setState({ settings: null }))

describe('TerminalSection', () => {
  it('offers the sizes, 12 px chosen and marked as the default, with a description', () => {
    useGlobalSettingsStore.setState({ settings: globalSettings() })
    render(<TerminalSection />)
    expect(within(screen.getByRole('region', { name: 'Terminal' })).getByRole('combobox')).toBe(select())
    expect([...select().options].map((option) => option.text)).toEqual([
      '10 px', '11 px', '12 px (default)', '13 px', '14 px', '16 px', '18 px', '20 px', '24 px'
    ])
    expect(select()).toHaveValue('12')
    expect(select()).toHaveAccessibleDescription(/An open terminal changes at once/)
  })

  it('shows the saved size, and is disabled until settings load', () => {
    const { rerender } = render(<TerminalSection />)
    expect(select()).toBeDisabled()
    useGlobalSettingsStore.setState({ settings: globalSettings({ terminalPanel: { fontSize: 18 } }) })
    rerender(<TerminalSection />)
    expect(select()).toBeEnabled()
    expect(select()).toHaveValue('18')
  })

  it('writes the size through the store as a number', () => {
    const update = vi.fn(async () => {})
    useGlobalSettingsStore.setState({ settings: globalSettings(), updateTerminalFontSize: update })
    render(<TerminalSection />)
    fireEvent.change(select(), { target: { value: '16' } })
    expect(update).toHaveBeenCalledWith(16)
  })
})
