// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

const calls = vi.hoisted(() => [] as string[])
const gateway = vi.hoisted(() => ({
  focusOrigin: vi.fn(
    async (tabId: string, from: string) => void calls.push(`origin:${tabId}:${from}`)
  ),
  focusPage: vi.fn(async (tabId: string) => void calls.push(`page:${tabId}`)),
  engine: vi.fn(() => 'view')
}))
const pageHost = vi.hoisted(() => ({ focus: vi.fn((tabId: string) => (calls.push(`element:${tabId}`), true)) }))
const applied = vi.hoisted(() => {
  const listeners = new Set<(tabId: string, visible: boolean) => void>()
  return { listeners, listener: (tabId: string, visible: boolean): void => [...listeners].forEach(l => l(tabId, visible)) }
})
const guard = vi.hoisted(() => ({ visible: null as string | null }))

vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../services/browser/browserViewBounds', () => ({
  browserViewBounds: {
    onVisibilityApplied: (listener: (tabId: string, visible: boolean) => void) => {
      applied.listeners.add(listener)
      return () => applied.listeners.delete(listener)
    }
  }
}))
vi.mock('../../../services/preview/OverlayGuardService', () => ({
  getOverlayGuard: () => ({ visiblePanelId: () => guard.visible })
}))
vi.mock('../../../services/browser/pageHost/pageHostLayer', () => ({ pageHostLayer: pageHost }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))

import { SHOW_WAIT_MS, useBrowserPageFocus } from './useBrowserPageFocus'
import { logger } from '../../../utils/logger'

const PANEL = 'browser-panel-1'
const TAB = 'browser-tab-1'

afterEach(() => {
  calls.length = 0
  guard.visible = null
  vi.clearAllMocks()
})

describe('useBrowserPageFocus', () => {
  it('names the toolbar as the origin before focusing a shown page', async () => {
    guard.visible = PANEL
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null })
    )
    await act(async () => result.current())
    expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
  })

  it('engine plan A4: on the <webview> engine also gives the page element the window\'s focus, after main focused the guest', async () => {
    guard.visible = PANEL
    gateway.engine.mockReturnValue('webview')
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null })
    )
    await act(async () => result.current())
    expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`, `element:${TAB}`])
    gateway.engine.mockReturnValue('view')
  })

  describe('<webview> engine: an element not shown yet (a tab switch) takes the focus once main reports the page shown', () => {
    /** The element refuses focus until `shown`, as pageHostLayer.focus does for a hidden clip. */
    let shown = false
    const listenersBefore = (): number => applied.listeners.size
    const ask = async (): Promise<void> => {
      guard.visible = PANEL
      gateway.engine.mockReturnValue('webview')
      pageHost.focus.mockImplementation((tabId: string) => (shown ? (calls.push(`element:${tabId}`), true) : false))
      const { result } = renderHook(() => useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null }))
      await act(async () => result.current())
    }
    afterEach(() => {
      shown = false
      gateway.engine.mockReturnValue('view')
      pageHost.focus.mockImplementation((tabId: string) => (calls.push(`element:${tabId}`), true))
      vi.useRealTimers()
      document.body.replaceChildren()
    })

    it('focuses the element on the report, once', async () => {
      await ask()
      const waiting = listenersBefore()
      expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
      shown = true
      await act(async () => applied.listener('browser-tab-2', true))
      await act(async () => applied.listener(TAB, false))
      expect(calls).not.toContain(`element:${TAB}`)
      await act(async () => applied.listener(TAB, true))
      expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`, `element:${TAB}`])
      expect(applied.listeners.size).toBe(waiting - 1)
      await act(async () => applied.listener(TAB, true))
      expect(calls.filter(c => c === `element:${TAB}`)).toHaveLength(1)
    })

    it('leaves focus that moved on to another element meanwhile', async () => {
      await ask()
      const field = document.body.appendChild(document.createElement('input'))
      field.focus()
      shown = true
      await act(async () => applied.listener(TAB, true))
      expect(calls).not.toContain(`element:${TAB}`)
      expect(field).toHaveFocus()
    })

    it(`stops waiting after ${SHOW_WAIT_MS} ms`, async () => {
      vi.useFakeTimers()
      await ask()
      const waiting = listenersBefore()
      await act(async () => vi.advanceTimersByTime(SHOW_WAIT_MS))
      expect(applied.listeners.size).toBe(waiting - 1)
      shown = true
      await act(async () => applied.listener(TAB, true))
      expect(calls).not.toContain(`element:${TAB}`)
    })
  })

  it('sends a request for the editor tab on screen at once while its page is covered: main keeps it until the page shows', async () => {
    // The guard shows no page: the Select menu's still image covers it, or the menu is closing.
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null, onScreen: true })
    )
    await act(async () => result.current())
    expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
    // Not kept here as well: main's show gives the focus, not a second request.
    await act(async () => applied.listener(TAB, true))
    expect(calls).toHaveLength(2)
  })

  it('does not send the request when focus moved on to another element before it went out (a click outside the menu on the terminal)', async () => {
    const terminal = document.createElement('textarea')
    document.body.appendChild(terminal)
    gateway.focusOrigin.mockImplementationOnce(async (tabId: string, from: string) => {
      calls.push(`origin:${tabId}:${from}`)
      terminal.focus()
    })
    const onFocused = vi.fn()
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null, onScreen: true, onFocused })
    )
    await act(async () => result.current())
    expect(calls).toEqual([`origin:${TAB}:toolbar`])
    expect(onFocused).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
    terminal.remove()
  })

  it('sends the request when the element focused at the request went and focus fell to the body (the menu closed)', async () => {
    const item = document.createElement('button')
    document.body.appendChild(item)
    item.focus()
    gateway.focusOrigin.mockImplementationOnce(async (tabId: string, from: string) => {
      calls.push(`origin:${tabId}:${from}`)
      item.remove()
    })
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null, onScreen: true })
    )
    await act(async () => result.current())
    expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
  })

  it('does not send a request for an editor tab that is not on screen, nor for a covered Erfana page', async () => {
    const hidden = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null, onScreen: false })
    )
    await act(async () => hidden.result.current())
    const erfana = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: 'loadError', onScreen: true })
    )
    await act(async () => erfana.result.current())
    expect(calls).toEqual([])
  })

  it('waits for main to report the page shown, when asked to', async () => {
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: 'empty' })
    )
    act(() => result.current(true))
    expect(calls).toEqual([])
    await act(async () => applied.listener('browser-tab-2', true))
    await act(async () => applied.listener(TAB, false))
    expect(calls).toEqual([])
    await act(async () => applied.listener(TAB, true))
    expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
    await act(async () => applied.listener(TAB, true))
    expect(calls).toHaveLength(2)
  })

  it('drops a waiting request when an Erfana page takes the area, and a plain one at once', async () => {
    const { result, rerender } = renderHook(
      (props: { page: string | null }) =>
        useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: props.page }),
      { initialProps: { page: 'empty' as string | null } }
    )
    act(() => result.current(true))
    rerender({ page: 'loadError' })
    await act(async () => applied.listener(TAB, true))
    expect(calls).toEqual([])
    act(() => result.current())
    await act(async () => applied.listener(TAB, true))
    expect(calls).toEqual([])
  })

  it('does nothing without a tab, and logs a refused focus', async () => {
    const none = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: null, erfanaPage: null })
    )
    act(() => none.result.current(true))
    guard.visible = PANEL
    gateway.focusOrigin.mockRejectedValueOnce(new Error('gone'))
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null })
    )
    await act(async () => result.current())
    expect(logger.warn).toHaveBeenCalled()
  })

  it('calls onFocused once main focused the page, also for a waiting request', async () => {
    guard.visible = PANEL
    const onFocused = vi.fn()
    const { result, rerender } = renderHook(
      (props: { page: string | null }) =>
        useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: props.page, onFocused }),
      { initialProps: { page: null as string | null } }
    )
    await act(async () => result.current())
    expect(onFocused).toHaveBeenCalledTimes(1)
    rerender({ page: 'empty' })
    act(() => result.current(true))
    expect(onFocused).toHaveBeenCalledTimes(1)
    await act(async () => applied.listener(TAB, true))
    expect(onFocused).toHaveBeenCalledTimes(2)
  })

  describe('a dropped request leaves one line (ids and flags only)', () => {
    const DROPPED = 'Browser tab page focus request dropped'

    it('logs a plain request for a page that is not shown, naming whether the panel was', () => {
      const { result } = renderHook(() =>
        useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null })
      )
      act(() => result.current())
      expect(logger.info).toHaveBeenCalledTimes(1)
      expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: TAB, reason: 'not-shown', panelShown: false, erfanaPage: null })
    })

    it('logs a plain request while an Erfana page holds the shown panel', () => {
      guard.visible = PANEL
      const { result } = renderHook(() =>
        useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: 'loadError' })
      )
      act(() => result.current())
      expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: TAB, reason: 'not-shown', panelShown: true, erfanaPage: 'loadError' })
    })

    it('does not log a waiting request, a sent one, or a request without a tab', async () => {
      const none = renderHook(() =>
        useBrowserPageFocus({ panelId: PANEL, tabId: null, erfanaPage: null })
      )
      act(() => none.result.current())
      const { result, rerender } = renderHook(
        (props: { page: string | null }) =>
          useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: props.page }),
        { initialProps: { page: 'empty' as string | null } }
      )
      act(() => result.current(true))
      guard.visible = PANEL
      rerender({ page: null })
      await act(async () => result.current())
      expect(calls).toEqual([`origin:${TAB}:toolbar`, `page:${TAB}`])
      expect(logger.info).not.toHaveBeenCalled()
    })

    it('logs a waiting request an Erfana page took over, once, and nothing when none was waiting', () => {
      const { result, rerender } = renderHook(
        (props: { page: string | null }) =>
          useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: props.page }),
        { initialProps: { page: 'empty' as string | null } }
      )
      rerender({ page: 'certificate' })
      expect(logger.info).not.toHaveBeenCalled()
      rerender({ page: 'empty' })
      act(() => result.current(true))
      rerender({ page: 'loadError' })
      rerender({ page: 'certificate' })
      expect(logger.info).toHaveBeenCalledTimes(1)
      expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: TAB, reason: 'erfana-page', erfanaPage: 'loadError' })
    })
  })

  it('does not call onFocused when main refused the focus', async () => {
    guard.visible = PANEL
    const onFocused = vi.fn()
    gateway.focusPage.mockRejectedValueOnce(new Error('gone'))
    const { result } = renderHook(() =>
      useBrowserPageFocus({ panelId: PANEL, tabId: TAB, erfanaPage: null, onFocused })
    )
    await act(async () => result.current())
    expect(logger.warn).toHaveBeenCalled()
    expect(onFocused).not.toHaveBeenCalled()
  })
})
