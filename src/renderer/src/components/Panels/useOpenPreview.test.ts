// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link useOpenPreview}: which files offer their preview, and which tab it opens. */
import { act, renderHook, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings, GlobalSettingsChanged } from '../../../../shared/ipc/global-settings-schema'
import { getDefaultGlobalSettings } from '../../../../shared/ipc/global-settings-schema'
import { useGlobalSettingsStore } from '../../stores/useGlobalSettingsStore'
import { useProjectStore } from '../../stores/useProjectStore'
import { useOpenPreview } from './useOpenPreview'

const checkEligibility = vi.fn()
/** Main's settings: what is saved, a save that ends when the test says so, and who hears of it. */
const listeners = new Set<(event: GlobalSettingsChanged) => void>()
let endSave: () => void = () => {}
const globalSettings = {
  set: vi.fn(
    (changedKey: keyof GlobalSettings, value: unknown) =>
      new Promise((resolve) => {
        endSave = () => {
          const settings = { ...getDefaultGlobalSettings(), [changedKey]: value } as GlobalSettings
          checkEligibility.mockResolvedValue({ eligible: settings.htmlPreview.enabled })
          listeners.forEach((listener) => listener({ settings, changedKey }))
          resolve({ success: true })
        }
      })
  ),
  onSettingsChanged: (listener: (event: GlobalSettingsChanged) => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}
const addPanel = vi.fn(() => ({ api: { setActive: vi.fn() }, group: { focus: vi.fn() } }))

describe('useOpenPreview', () => {
  beforeEach(() => {
    checkEligibility.mockReset()
    addPanel.mockClear()
    ;(window as unknown as { api: unknown }).api = { preview: { checkEligibility }, globalSettings }
    useProjectStore.setState({ dockviewApi: { getPanel: () => undefined, panels: [], addPanel } as unknown as DockviewApi })
  })
  afterEach(() => useProjectStore.setState({ dockviewApi: null }))

  const open = (filePath: string | undefined, isVisible = true) =>
    renderHook((props) => useOpenPreview(props.filePath, props.isVisible), { initialProps: { filePath, isVisible } })

  it.each([
    ['/p/notes.md', 'markdownPreview'],
    ['/p/logo.svg', 'imageViewer'],
    ['/p/page.html', 'htmlPreview']
  ])('%s opens in the %s tab', async (path, component) => {
    checkEligibility.mockResolvedValue({ eligible: true })
    const { result } = open(path)
    await waitFor(() => expect(result.current).toBeDefined())
    act(() => result.current?.())
    expect(addPanel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ component }))
  })

  it.each(['/p/main.py', undefined])('%s has none', async (path) => {
    const { result } = open(path)
    await act(async () => {})
    expect(result.current).toBeUndefined()
  })

  it('an HTML page that may not run has none, and is asked about again when the tab is shown', async () => {
    checkEligibility.mockResolvedValue({ eligible: false, reason: 'gitignored' })
    const { result, rerender } = open('/p/page.html')
    await act(async () => {})
    expect(result.current).toBeUndefined()
    checkEligibility.mockResolvedValue({ eligible: true })
    rerender({ filePath: '/p/page.html', isVisible: false })
    rerender({ filePath: '/p/page.html', isVisible: true })
    await waitFor(() => expect(result.current).toBeDefined())
  })

  it.each([true, false])('follows the HTML preview setting while the tab is on screen, asked once it is saved (to %s)', async (enabled) => {
    const settings = getDefaultGlobalSettings()
    useGlobalSettingsStore.setState({ settings: { ...settings, htmlPreview: { ...settings.htmlPreview, enabled: !enabled } } })
    checkEligibility.mockResolvedValue({ eligible: !enabled })
    const { result } = open('/p/page.html')
    await act(async () => {})
    expect(result.current !== undefined).toBe(!enabled)

    // The store shows the new value at once; main does not have it yet
    act(() => void useGlobalSettingsStore.getState().updateHtmlPreviewEnabled(enabled))
    await act(async () => {})
    expect(useGlobalSettingsStore.getState().settings?.htmlPreview.enabled).toBe(enabled)
    expect(checkEligibility).toHaveBeenCalledOnce()

    await act(async () => endSave())
    expect(checkEligibility).toHaveBeenCalledTimes(2)
    expect(result.current !== undefined).toBe(enabled)
  })

  it('follows a reset of all settings while the tab is on screen', async () => {
    checkEligibility.mockResolvedValue({ eligible: false })
    const { result } = open('/p/page.html')
    await act(async () => {})
    expect(result.current).toBeUndefined()

    checkEligibility.mockResolvedValue({ eligible: true })
    await act(async () => listeners.forEach((listener) => listener({ settings: getDefaultGlobalSettings(), changedKey: 'reset' })))
    expect(result.current).toBeDefined()
  })

  it('asks again when the setting is saved while an older answer is still on its way', async () => {
    let answerOld: (verdict: { eligible: boolean }) => void = () => {}
    checkEligibility.mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)))
    const { result } = open('/p/page.html')
    await act(async () => {})
    void globalSettings.set('htmlPreview', { enabled: false, comments: { enabled: true } })
    await act(async () => endSave())
    await act(async () => answerOld({ eligible: true }))
    expect(checkEligibility).toHaveBeenCalledTimes(2)
    expect(result.current).toBeUndefined()
  })

  it('another setting asks nothing, and a hidden, closed or non-HTML tab does not listen', async () => {
    checkEligibility.mockResolvedValue({ eligible: true })
    const { rerender, unmount } = open('/p/page.html')
    await act(async () => {})
    void globalSettings.set('logging', { level: 'info' })
    await act(async () => endSave())
    expect(checkEligibility).toHaveBeenCalledOnce()
    rerender({ filePath: '/p/page.html', isVisible: false })
    expect(listeners.size).toBe(0)
    rerender({ filePath: '/p/notes.md', isVisible: true })
    expect(listeners.size).toBe(0)
    rerender({ filePath: '/p/page.html', isVisible: true })
    expect(listeners.size).toBe(1)
    unmount()
    expect(listeners.size).toBe(0)
  })

  it('does not offer the preview of the file it had before', async () => {
    const { result, rerender } = open('/p/notes.md')
    await waitFor(() => expect(result.current).toBeDefined())
    rerender({ filePath: '/p/main.py', isVisible: true })
    expect(result.current).toBeUndefined()
  })
})
