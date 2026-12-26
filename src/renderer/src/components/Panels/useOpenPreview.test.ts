// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link useOpenPreview}: which files offer their preview, and which tab it opens. */
import { act, renderHook, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '../../stores/useProjectStore'
import { useOpenPreview } from './useOpenPreview'

const checkEligibility = vi.fn()
const addPanel = vi.fn(() => ({ api: { setActive: vi.fn() }, group: { focus: vi.fn() } }))

describe('useOpenPreview', () => {
  beforeEach(() => {
    checkEligibility.mockReset()
    addPanel.mockClear()
    ;(window as unknown as { api: unknown }).api = { preview: { checkEligibility } }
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

  it('does not offer the preview of the file it had before', async () => {
    const { result, rerender } = open('/p/notes.md')
    await waitFor(() => expect(result.current).toBeDefined())
    rerender({ filePath: '/p/main.py', isVisible: true })
    expect(result.current).toBeUndefined()
  })
})
