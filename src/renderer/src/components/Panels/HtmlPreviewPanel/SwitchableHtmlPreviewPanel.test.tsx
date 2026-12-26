// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** What a preview tab holds while **Run HTML files** is off, and after it comes on again. */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import type { IDockviewPanelProps } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useGlobalSettingsStore } from '../../../stores/useGlobalSettingsStore'
import { useSettingsStore } from '../../../stores/useSettingsStore'
import type { HtmlPreviewPanelParams } from './HtmlPreviewPanel'

const { openFileInPanel, opened, closed, reportActiveTab } = vi.hoisted(() => ({ openFileInPanel: vi.fn(), opened: vi.fn(), closed: vi.fn(), reportActiveTab: vi.fn() }))
vi.mock('../../../services/previewGateway', () => ({ previewGateway: { reportActiveTab } }))
vi.mock('../../../utils/openFileInPanel', () => ({ openFileInPanel }))
// The panel opens its page on mount and closes it on unmount; that is all this file needs of it.
vi.mock('./HtmlPreviewPanel', () => ({
  HtmlPreviewPanel: () => {
    useEffect(() => {
      opened()
      return () => closed()
    }, [])
    return <div>the page</div>
  }
}))

import { SwitchableHtmlPreviewPanel } from './SwitchableHtmlPreviewPanel'

const FILE = '/project/index.html'
const containerApi = {}
const api = { id: 'preview-1', isActive: true, onDidActiveChange: () => ({ dispose: () => {} }) }
const props = { params: { filePath: FILE }, api, containerApi } as unknown as IDockviewPanelProps<HtmlPreviewPanelParams>
const initial = useGlobalSettingsStore.getState().settings

/** Set the switch as a settings change does. */
function setSwitch(enabled: boolean): void {
  useGlobalSettingsStore.setState({ settings: { htmlPreview: { enabled } } as never })
}

describe('SwitchableHtmlPreviewPanel', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => {
    useGlobalSettingsStore.setState({ settings: initial })
    useSettingsStore.getState().closeSettings()
  })

  it.each([
    ['the switch is on', () => setSwitch(true)],
    ['the settings are not loaded yet', () => useGlobalSettingsStore.setState({ settings: null as never })]
  ])('runs the page when %s', (_name, given) => {
    given()
    render(<SwitchableHtmlPreviewPanel {...props} />)
    expect(screen.getByText('the page')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('switched off under an open page: the page closes and the tab says why', () => {
    setSwitch(true)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    act(() => setSwitch(false))
    expect(closed).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('the page')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This page is not running because “Run HTML files” is off. Turn it on in Settings to see the page.'
    )
  })

  it('switched on again: the page opens by itself', () => {
    setSwitch(false)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    expect(opened).not.toHaveBeenCalled()
    act(() => setSwitch(true))
    expect(opened).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['on', true],
    ['off', false]
  ])('switched %s: main knows this tab is the active one, so View > Reload leaves the window alone', (_name, enabled) => {
    setSwitch(enabled)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    expect(reportActiveTab).toHaveBeenCalledExactlyOnceWith({ panelId: 'preview-1', active: true })
  })

  it('the switch flips under the tab: it is still the active one, with no gap', () => {
    setSwitch(true)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    act(() => setSwitch(false))
    expect(reportActiveTab).toHaveBeenCalledTimes(1)
  })

  it('switched off: Cmd/Ctrl+R does nothing, and does not reach the menu either', () => {
    setSwitch(false)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    const taken = [{ metaKey: true }, { ctrlKey: true }].filter(modifier => {
      const event = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true, ...modifier })
      document.body.dispatchEvent(event)
      return event.defaultPrevented
    })
    // The platform's own chord, and only that one.
    expect(taken).toHaveLength(1)
  })

  it('opens Settings, where the switch is', async () => {
    setSwitch(false)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    expect(useSettingsStore.getState().isOpen).toBe(false)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open settings' }))
    expect(useSettingsStore.getState()).toMatchObject({ isOpen: true, focusSection: 'html-preview' })
    expect(openFileInPanel).not.toHaveBeenCalled()
  })

  it('offers the source while it is off', async () => {
    setSwitch(false)
    render(<SwitchableHtmlPreviewPanel {...props} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open as source' }))
    expect(openFileInPanel).toHaveBeenCalledExactlyOnceWith(containerApi, FILE, { kind: 'editor' })
  })
})
