// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for useTerminalResize Hook
 *
 * @module TerminalPanel/hooks/useTerminalResize.test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import { useTerminalResize } from './useTerminalResize'

// Mock logger
vi.mock('../../../../utils/logger', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn()
  }
}))

// Mock ResizeObserver
const mockResizeObserverObserve = vi.fn()
const mockResizeObserverDisconnect = vi.fn()
const mockResizeObserverCallback = vi.fn()

vi.stubGlobal(
  'ResizeObserver',
  vi.fn(function (callback: ResizeObserverCallback) {
    mockResizeObserverCallback.mockImplementation(callback)
    return {
      observe: mockResizeObserverObserve,
      disconnect: mockResizeObserverDisconnect,
      unobserve: vi.fn()
    }
  })
)

describe('useTerminalResize', () => {
  const mockFit = vi.fn()
  const mockProposeDimensions = vi.fn(() => ({ cols: 80, rows: 24 }))
  const mockResizePty = vi.fn()

  const createMockRefs = (terminalId: string | null = 'terminal-1') => ({
    terminalRef: { current: document.createElement('div') },
    fitAddonRef: { current: { fit: mockFit, proposeDimensions: mockProposeDimensions } as unknown as FitAddon },
    xtermRef: {
      current: { cols: 80, rows: 24 } as unknown as Terminal
    },
    terminalId,
    resizePty: mockResizePty
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not set up observer when terminalId is null', () => {
    const refs = createMockRefs(null)

    renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    expect(mockResizeObserverObserve).not.toHaveBeenCalled()
  })

  it('sets up ResizeObserver when terminal is ready', () => {
    const refs = createMockRefs('terminal-1')

    renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    expect(mockResizeObserverObserve).toHaveBeenCalledWith(refs.terminalRef.current)
  })

  it('disconnects observer on cleanup', () => {
    const refs = createMockRefs('terminal-1')

    const { unmount } = renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    unmount()

    expect(mockResizeObserverDisconnect).toHaveBeenCalled()
  })

  it('calls fitAddon.fit on initial timeout', () => {
    const refs = createMockRefs('terminal-1')

    renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    // Fast-forward past initial delay
    act(() => {
      vi.advanceTimersByTime(100)
    })

    expect(mockFit).toHaveBeenCalled()
  })

  it('calls resizePty when dimensions change significantly', () => {
    const refs = createMockRefs('terminal-1')
     
    ;(refs.xtermRef.current as any).cols = 100
     
    ;(refs.xtermRef.current as any).rows = 30

    renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    // Fast-forward past initial delay
    act(() => {
      vi.advanceTimersByTime(100)
    })

    expect(mockResizePty).toHaveBeenCalledWith('terminal-1', 100, 30)
  })

  it('provides triggerResize function', () => {
    const refs = createMockRefs('terminal-1')

    const { result } = renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    expect(typeof result.current.triggerResize).toBe('function')

    act(() => {
      result.current.triggerResize()
    })

    expect(mockFit).toHaveBeenCalled()
  })

  it('keeps the last size while the panel is collapsed, then resizes again on expand (#465)', () => {
    const refs = createMockRefs('terminal-1')
    ;(refs.xtermRef.current as { cols: number }).cols = 120
    ;(refs.xtermRef.current as { rows: number }).rows = 30

    const { result } = renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(mockResizePty).toHaveBeenLastCalledWith('terminal-1', 120, 30)
    mockFit.mockClear()
    mockResizePty.mockClear()

    // Collapsed: the container is 0 px wide and FitAddon proposes 2 columns
    mockProposeDimensions.mockReturnValueOnce({ cols: 2, rows: 1 })
    act(() => {
      result.current.triggerResize()
    })
    expect(mockFit).not.toHaveBeenCalled()
    expect(mockResizePty).not.toHaveBeenCalled()

    // Expanded at a new width: the fit and the PTY resize happen again
    ;(refs.xtermRef.current as { cols: number }).cols = 100
    act(() => {
      result.current.triggerResize()
    })
    expect(mockFit).toHaveBeenCalledTimes(1)
    expect(mockResizePty).toHaveBeenCalledWith('terminal-1', 100, 30)
  })

  it('fits again and tells the PTY for another text size and for a new PTY, even at the same size', () => {
    const refs = createMockRefs()
    const { rerender } = renderHook(
      ({ terminalId, fontSize }) => useTerminalResize({ ...refs, terminalId, fontSize }),
      { initialProps: { terminalId: 'terminal-1', fontSize: 12 } }
    )
    const settle = (): void => act(() => void vi.advanceTimersByTime(100))
    settle()
    expect(mockResizePty).toHaveBeenCalledTimes(1)

    rerender({ terminalId: 'terminal-1', fontSize: 18 })
    settle()
    expect(mockResizePty).toHaveBeenCalledTimes(2)

    rerender({ terminalId: 'terminal-2', fontSize: 18 })
    settle()
    expect(mockResizePty).toHaveBeenLastCalledWith('terminal-2', 80, 24)

    // Nothing changed: no resize
    rerender({ terminalId: 'terminal-2', fontSize: 18 })
    settle()
    expect(mockResizePty).toHaveBeenCalledTimes(3)
  })

  it('clears pending timeouts on unmount', () => {
    const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout')
    const refs = createMockRefs('terminal-1')

    const { unmount } = renderHook(() =>
      useTerminalResize({
        ...refs,
        terminalRef: refs.terminalRef as React.RefObject<HTMLDivElement | null>,
        fitAddonRef: refs.fitAddonRef,
        xtermRef: refs.xtermRef
      })
    )

    unmount()

    // Should have cleared the initial timeout
    expect(clearTimeoutSpy).toHaveBeenCalled()
  })
})
