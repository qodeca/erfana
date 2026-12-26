// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** What a preview tab tells main about being the active one (`useReportActivePreview.ts`). */
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { reportActiveTab } = vi.hoisted(() => ({ reportActiveTab: vi.fn() }))
vi.mock('../../../../services/previewGateway', () => ({ previewGateway: { reportActiveTab } }))

import { useReportActivePreview } from './useReportActivePreview'

/** A dockview panel api whose tab can become active or stop being it. */
function panelApi(isActive: boolean) {
  const listeners = new Set<(event: { isActive: boolean }) => void>()
  return {
    isActive,
    onDidActiveChange(listener: (event: { isActive: boolean }) => void) {
      listeners.add(listener)
      return { dispose: () => void listeners.delete(listener) }
    },
    set(next: boolean) {
      this.isActive = next
      listeners.forEach(listener => listener({ isActive: next }))
    }
  }
}

describe('useReportActivePreview', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reports the tab as it becomes active, stops being it, and closes', () => {
    const api = panelApi(false)
    const { unmount } = renderHook(() => useReportActivePreview(api, 'preview-1'))
    expect(reportActiveTab).not.toHaveBeenCalled()
    act(() => api.set(true))
    expect(reportActiveTab).toHaveBeenLastCalledWith({ panelId: 'preview-1', active: true })
    act(() => api.set(false))
    expect(reportActiveTab).toHaveBeenLastCalledWith({ panelId: 'preview-1', active: false })
    act(() => api.set(true))
    unmount()
    expect(reportActiveTab).toHaveBeenCalledTimes(4)
    expect(reportActiveTab).toHaveBeenLastCalledWith({ panelId: 'preview-1', active: false })
  })

  it('reports nothing without a dockview api', () => {
    renderHook(() => useReportActivePreview(undefined, 'preview-1'))
    expect(reportActiveTab).not.toHaveBeenCalled()
  })
})
