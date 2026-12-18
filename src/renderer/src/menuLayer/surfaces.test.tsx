// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's page (#530 plan slice 12): which surface it draws, models
 * checked again before they are drawn, the toast copy pointer-only and hidden
 * from assistive tech (QG M3, SEC-6), and every surface's size reported for
 * its revision.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../constants/testids'
import { LabelSurface, LabelSurfaceView } from './LabelSurface'
import { ToastSurfaceView } from './ToastSurface'
import { onLayerModel, startLayer, surfaceOf } from './layerApi'

let deliver: (message: unknown) => void
const api = { ready: vi.fn(), onModel: vi.fn((callback: (message: unknown) => void) => (deliver = callback)), report: vi.fn() }

beforeEach(() => {
  ;(window as unknown as { menuLayerApi: typeof api }).menuLayerApi = api
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('layerApi', () => {
  it('reads the surface from the URL, and nothing else', () => {
    expect(surfaceOf('?surface=menu')).toBe('menu')
    expect(surfaceOf('?surface=toast')).toBe('toast')
    expect(surfaceOf('?surface=label')).toBe('label')
    expect(surfaceOf('?surface=evil')).toBeNull()
    expect(surfaceOf('')).toBeNull()
  })

  it('tells main it is ready after it listens, drops malformed and foreign models, and replays the last one', () => {
    startLayer('label')
    expect(api.onModel).toHaveBeenCalledBefore(api.ready)
    const heard = vi.fn()
    const unsubscribe = onLayerModel(heard)
    deliver({ surface: 'label', model: { revision: 0, text: '<img src=x>', extra: true } })
    deliver({ surface: 'menu', model: null })
    expect(heard).not.toHaveBeenCalled()
    deliver({ surface: 'label', model: { revision: 1, text: 'Select mode' } })
    expect(heard).toHaveBeenCalledWith({ surface: 'label', model: { revision: 1, text: 'Select mode' } })
    unsubscribe()
    const late = vi.fn()
    onLayerModel(late)()
    expect(late).toHaveBeenCalledWith({ surface: 'label', model: { revision: 1, text: 'Select mode' } })
  })
})

describe('ToastSurfaceView', () => {
  const MODEL = {
    revision: 4,
    toasts: [{ id: 't1', kind: 'warning' as const, title: 'Approve a remote host?', message: 'cdn.example.com', actionLabel: 'Approve', closable: true, count: 2 }]
  }

  it('is hidden from assistive tech, keeps its buttons out of the Tab order, and reports its size', () => {
    const report = vi.fn()
    const { container } = render(<ToastSurfaceView model={MODEL} report={report} />)
    expect(container.querySelector('.toast-container')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId(TEST_IDS.TOAST_BTN_ACTION)).toHaveAttribute('tabindex', '-1')
    expect(screen.getByTestId(TEST_IDS.TOAST_BTN_DISMISS)).toHaveAttribute('tabindex', '-1')
    expect(screen.getByTestId(TEST_IDS.TOAST_COUNT)).toHaveTextContent('×2')
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: 'size', revision: 4 }))
  })

  it('a press takes no focus; a click reports the action or the close, running nothing here', () => {
    const report = vi.fn()
    render(<ToastSurfaceView model={MODEL} report={report} />)
    const action = screen.getByTestId(TEST_IDS.TOAST_BTN_ACTION)
    expect(fireEvent.mouseDown(action)).toBe(false)
    fireEvent.click(action)
    expect(report).toHaveBeenLastCalledWith({ kind: 'toastAction', id: 't1' })
    fireEvent.click(screen.getByTestId(TEST_IDS.TOAST_BTN_DISMISS))
    expect(report).toHaveBeenLastCalledWith({ kind: 'toastClosed', id: 't1' })
  })
})

describe('LabelSurface', () => {
  it('draws the words, hidden from assistive tech, and reports its size', () => {
    const report = vi.fn()
    render(<LabelSurfaceView model={{ revision: 2, text: 'Select mode · Esc to leave' }} report={report} />)
    expect(screen.getByText('Select mode · Esc to leave')).toHaveAttribute('aria-hidden', 'true')
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: 'size', revision: 2 }))
  })

  it('follows main’s models and draws nothing for `null`', () => {
    startLayer('label')
    render(<LabelSurface />)
    act(() => deliver({ surface: 'label', model: { revision: 3, text: 'Esc closes the menu' } }))
    expect(screen.getByText('Esc closes the menu')).toBeInTheDocument()
    act(() => deliver({ surface: 'label', model: null }))
    expect(screen.queryByText('Esc closes the menu')).toBeNull()
  })
})
