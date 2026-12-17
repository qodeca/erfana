// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The menu layer's `find` surface (owner UAT, 2026-12-16): a pointer copy of
 * the main window's find bar – hidden from assistive tech, never focused,
 * drawing the window's text, caret and focus, and reporting presses only.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FindModel } from '../../../shared/ipc/menu-layer-schema'
import { FindSurfaceView } from './FindSurface'
import { surfaceOf } from './layerApi'

const MODEL: FindModel = { revision: 7, text: 'cat', selection: [1, 1], placeholder: 'Search...', toggles: [], count: '2 of 5', canStep: true, focus: 'field' }

function control(container: HTMLElement, name: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-find-control="${name}"]`)
  if (found === null) throw new Error(`no ${name} control`)
  return found
}

describe('FindSurfaceView', () => {
  it('is a surface of the layer page', () => {
    expect(surfaceOf('?surface=find')).toBe('find')
  })

  it('draws the bar hidden from assistive tech, out of the Tab order, and reports its size', () => {
    const report = vi.fn()
    const { container } = render(<FindSurfaceView model={MODEL} report={report} />)
    expect(container.querySelector('.search-bar')).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('input')).toBeNull()
    for (const button of container.querySelectorAll('button')) expect(button).toHaveAttribute('tabindex', '-1')
    expect(container.querySelector('.search-match-count')).toHaveTextContent('2 of 5')
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: 'size', revision: 7 }))
  })

  it('draws the window’s text with its caret, its selection, or the placeholder', () => {
    const { container, rerender } = render(<FindSurfaceView model={MODEL} report={vi.fn()} />)
    const field = control(container, 'field')
    expect(field).toHaveTextContent('cat')
    expect(field.querySelector('.erf-menu-layer__find-caret')?.previousSibling?.textContent).toBe('c')
    rerender(<FindSurfaceView model={{ ...MODEL, selection: [0, 2] }} report={vi.fn()} />)
    expect(field.querySelector('.erf-menu-layer__find-selected')).toHaveTextContent('ca')
    expect(field.querySelector('.erf-menu-layer__find-caret')).toBeNull()
    rerender(<FindSurfaceView model={{ ...MODEL, text: '', selection: [0, 0], focus: null }} report={vi.fn()} />)
    expect(field).toHaveTextContent('Search...')
    expect(field.querySelector('.erf-menu-layer__find-caret')).toBeNull()
  })

  it('rings the control the window’s keyboard focus is on', () => {
    const { container } = render(<FindSurfaceView model={{ ...MODEL, focus: 'next' }} report={vi.fn()} />)
    expect(control(container, 'next')).toHaveClass('erf-menu-layer__find-focus')
    expect(control(container, 'previous')).not.toHaveClass('erf-menu-layer__find-focus')
  })

  it('a press takes no focus and reports its control, running nothing here', () => {
    const report = vi.fn()
    const { container } = render(<FindSurfaceView model={MODEL} report={report} />)
    expect(fireEvent.mouseDown(control(container, 'field'))).toBe(false)
    expect(report).toHaveBeenLastCalledWith({ kind: 'findAction', control: 'field' })
    expect(fireEvent.mouseDown(control(container, 'next'))).toBe(false)
    fireEvent.click(control(container, 'next'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'findAction', control: 'next' })
    fireEvent.click(control(container, 'previous'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'findAction', control: 'previous' })
    fireEvent.click(control(container, 'close'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'findAction', control: 'close' })
  })

  it('draws the previews’ Aa and ab between the field and the count, and reports a press on one', () => {
    const report = vi.fn()
    const toggles: FindModel['toggles'] = [
      { control: 'case', label: 'Aa', active: true, disabled: false },
      { control: 'word', label: 'ab', active: false, disabled: true }
    ]
    const { container } = render(<FindSurfaceView model={{ ...MODEL, toggles, focus: 'case' }} report={report} />)
    expect(container.querySelector('.search-toggles')?.previousElementSibling).toBe(control(container, 'field'))
    expect(control(container, 'case')).toHaveClass('active', 'erf-menu-layer__find-focus')
    expect(control(container, 'case')).toHaveAttribute('tabindex', '-1')
    expect(control(container, 'word')).toBeDisabled()
    fireEvent.click(control(container, 'case'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'findAction', control: 'case' })
    report.mockClear()
    fireEvent.click(control(container, 'word'))
    expect(report).not.toHaveBeenCalled()
  })

  it('Previous and Next do nothing while the field is empty', () => {
    const report = vi.fn()
    const { container } = render(<FindSurfaceView model={{ ...MODEL, text: '', selection: [0, 0], canStep: false }} report={report} />)
    report.mockClear()
    expect(control(container, 'next')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(control(container, 'next'))
    fireEvent.click(control(container, 'previous'))
    expect(report).not.toHaveBeenCalled()
  })
})
