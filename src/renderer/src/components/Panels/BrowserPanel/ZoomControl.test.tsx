// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { ZOOM_REASONS, ZoomControl, zoomBlocked } from './ZoomControl'
import { ZOOM_MAX_PERCENT, ZOOM_MIN_PERCENT } from '../../../../../shared/browser/zoomSteps'

afterEach(cleanup)

const out = (): HTMLElement => screen.getByRole('button', { name: 'Zoom out' })
const zoomIn = (): HTMLElement => screen.getByRole('button', { name: 'Zoom in' })
const pct = (): HTMLElement => screen.getByRole('button', { name: /% zoom, reset to 100%$/ })

describe('ZoomControl (#530 slice 10, frame #row2-zoom)', () => {
  it('is a group of −, the percent and +, in that order', () => {
    render(<ZoomControl percent={125} live onZoom={vi.fn()} />)
    const group = screen.getByRole('group', { name: 'Zoom' })
    expect([...group.querySelectorAll('button')].map(b => b.getAttribute('aria-label'))).toEqual(['Zoom out', '125% zoom, reset to 100%', 'Zoom in'])
    expect(pct()).toHaveTextContent('125%')
  })

  it('steps and resets; the percent says it resets to 100% with its key', () => {
    const onZoom = vi.fn()
    render(<ZoomControl percent={125} live onZoom={onZoom} />)
    fireEvent.click(out())
    fireEvent.click(zoomIn())
    fireEvent.click(pct())
    expect(onZoom.mock.calls.map(c => c[0])).toEqual(['out', 'in', 'reset'])
    expect(pct()).toHaveAttribute('data-tip', 'Reset zoom to 100% (⌘0)')
    expect(pct()).toHaveAttribute('aria-keyshortcuts', 'Meta+0')
    expect(pct()).not.toHaveAttribute('aria-disabled')
  })

  it('at 100% the percent is aria-disabled with "Already at 100%": focus and tooltip kept, the press does nothing', () => {
    const onZoom = vi.fn()
    render(<ZoomControl percent={100} live onZoom={onZoom} />)
    expect(pct()).toHaveAttribute('aria-disabled', 'true')
    expect(pct()).not.toBeDisabled()
    expect(pct()).toHaveAttribute('data-tip', `Reset zoom to 100% (⌘0)\n${ZOOM_REASONS.atDefault}`)
    expect(pct()).toHaveAccessibleDescription(`Reset zoom to 100% (⌘0) – ${ZOOM_REASONS.atDefault}`)
    pct().focus()
    expect(pct()).toHaveFocus()
    fireEvent.click(pct())
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('disables − at the smallest zoom and + at the largest, each with its reason', () => {
    const onZoom = vi.fn()
    const { rerender } = render(<ZoomControl percent={ZOOM_MIN_PERCENT} live onZoom={onZoom} />)
    expect(out()).toHaveAttribute('aria-disabled', 'true')
    expect(out().dataset.tip).toContain(ZOOM_REASONS.smallest)
    expect(zoomIn()).not.toHaveAttribute('aria-disabled')
    fireEvent.click(out())
    rerender(<ZoomControl percent={ZOOM_MAX_PERCENT} live onZoom={onZoom} />)
    expect(zoomIn()).toHaveAttribute('aria-disabled', 'true')
    expect(zoomIn().dataset.tip).toContain(ZOOM_REASONS.largest)
    fireEvent.click(zoomIn())
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('without a page all three wait, saying "Load a page first"', () => {
    render(<ZoomControl percent={125} live={false} onZoom={vi.fn()} />)
    for (const button of [out(), pct(), zoomIn()]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button.dataset.tip).toContain(ZOOM_REASONS.noPage)
    }
  })

  it('zoomBlocked decides the reasons at the boundaries', () => {
    expect(zoomBlocked(100, true, 'in')).toBeNull()
    expect(zoomBlocked(100, true, 'reset')).toBe(ZOOM_REASONS.atDefault)
    expect(zoomBlocked(90, true, 'reset')).toBeNull()
    expect(zoomBlocked(ZOOM_MIN_PERCENT, true, 'out')).toBe(ZOOM_REASONS.smallest)
    expect(zoomBlocked(ZOOM_MAX_PERCENT, true, 'in')).toBe(ZOOM_REASONS.largest)
    expect(zoomBlocked(125, false, 'out')).toBe(ZOOM_REASONS.noPage)
  })
})
